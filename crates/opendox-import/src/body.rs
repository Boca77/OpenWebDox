//! Walks a .docx's text and builds [`Content`] from it.

use std::cell::{Cell, RefCell};
use std::collections::{HashMap, HashSet};

use opendox_model::{
    list_indent, CharFormat, CommentEnd, Content, ContentBlock, ContentObject, ContentParagraph,
    FieldKind, FormatRun, ImageData, ImageProps, ListFormat, ListKind, PageSetup, ParagraphFormat,
    Script, StyleName, IMAGE_PLACEHOLDER,
};
use roxmltree::{Document, Node};

use crate::comments::Comments;
use crate::drawing::{self, Column};
use crate::numbering::{Item, Numbering};
use crate::package::{rels, Part};
use crate::styles::{draws, hex, LineHeight, PProps, RProps, Style, Styles, Theme};
use crate::symbols::symbol;
use crate::xml::{twips, NodeExt};
use crate::zip::Zip;
use crate::{DocxOptions, ImportError, Imported, Warning, Warnings};

/// How deep tables, content controls and the like may nest. Real documents stay under ten.
const MAX_DEPTH: u32 = 60;
/// The most picture data one document may hold, counting repeated pictures each time.
const MAX_PICTURES: usize = 256 << 20;
/// Word's own limit.
const MAX_COLUMNS: usize = 63;

/// Reads a Word document.
pub fn docx(bytes: &[u8], options: &DocxOptions) -> Result<Imported, ImportError> {
    let zip = Zip::open(bytes)?;
    let name = rels(&zip, "")?
        .into_values()
        .find(|r| r.kind == "officeDocument")
        .map_or_else(|| "word/document.xml".to_owned(), |r| r.target);
    let main = Part::load(&zip, &name)?.ok_or(ImportError::NotDocx)?;
    let tree = main.parse()?;
    // A spreadsheet or presentation is the same kind of file with something else inside.
    let body = Some(tree.root_element())
        .filter(|r| r.local() == "document")
        .and_then(|r| r.child("body"))
        .ok_or(ImportError::NotDocx)?;

    // The other parts. One that's missing or broken is left out: the text matters most.
    let mut parts: HashMap<&str, Part> = HashMap::new();
    for rel in main.rels.values().filter(|r| !r.external) {
        let wanted = [
            "styles",
            "numbering",
            "theme",
            "settings",
            "footnotes",
            "endnotes",
            "comments",
            "commentsExtended",
            "header",
            "footer",
        ];
        if wanted.contains(&rel.kind.as_str()) && !parts.contains_key(rel.target.as_str()) {
            match Part::load(&zip, &rel.target) {
                Ok(Some(p)) => {
                    parts.insert(&rel.target, p);
                }
                Err(ImportError::TooLarge) => return Err(ImportError::TooLarge),
                Ok(None) | Err(_) => {}
            }
        }
    }
    let mut trees: HashMap<&str, Document> = HashMap::new();
    for (name, part) in &parts {
        match part.parse() {
            Ok(t) => {
                trees.insert(name, t);
            }
            Err(ImportError::TooLarge) => return Err(ImportError::TooLarge),
            Err(_) => {}
        }
    }
    let of_kind = |kind: &str| {
        let rel = main.rels.values().find(|r| r.kind == kind)?;
        let name = rel.target.as_str();
        Some((trees.get(name)?.root_element(), parts.get(name)?))
    };
    let root = |kind: &str| of_kind(kind).map(|(n, _)| n);

    let sections = Sections::find(body);
    let chosen = sections.chosen();
    let warnings = Warnings::default();
    let page = chosen.and_then(page_setup);
    let setup = page.unwrap_or_default();
    let theme = Theme::parse(root("theme"));
    let mut notes = HashMap::new();
    for kind in ["footnotes", "endnotes"] {
        if let Some((n, part)) = of_kind(kind) {
            for note in n.kids() {
                // Separators are notes of a special type.
                if matches!(note.attr("type"), None | Some("normal")) {
                    if let Some(id) = note.attr("id") {
                        notes.insert((kind, id), (note, part));
                    }
                }
            }
        }
    }
    let mut comments = Comments::parse(root("comments"), root("commentsExtended"));
    let cx = Cx {
        zip: &zip,
        styles: Styles::parse(root("styles"), &theme),
        theme,
        numbering: Numbering::parse(root("numbering")),
        fonts: options
            .default_font
            .split(',')
            .map(|f| f.trim().trim_matches(['"', '\'']).to_lowercase())
            .collect(),
        size: options.default_size,
        column: Column {
            page_width: setup.width,
            margin_left: setup.margin_left,
            width: setup.width - setup.margin_left - setup.margin_right,
        },
        notes,
        comments: std::mem::take(&mut comments.by_id),
        started: RefCell::default(),
        pictures: RefCell::default(),
        picture_bytes: Cell::new(0),
        failed: RefCell::default(),
        warnings,
    };

    let mut walker = Walker::new(&cx, &main, Region::Body, 0);
    walker.breaks = sections.breaks();
    walker.blocks(body);
    let blocks = walker.finish();

    let margin = |kind: &str| -> Option<Vec<ContentParagraph>> {
        let id = sections.reference(kind)?;
        let name = main.rels.get(id)?.target.as_str();
        let (tree, part) = (trees.get(name)?, parts.get(name)?);
        let mut w = Walker::new(&cx, part, Region::Margin, 0);
        w.blocks(tree.root_element());
        let paras = w.paragraphs();
        // Word leaves empty ones behind; here they'd only take up space.
        paras
            .iter()
            .any(|p| !p.text.trim().is_empty())
            .then_some(paras)
    };
    let (header, footer) = (margin("headerReference"), margin("footerReference"));
    let even = root("settings").and_then(|s| s.flag("evenAndOddHeaders")) == Some(true);
    sections.warn(even, &cx.warnings);

    if let Some(e) = cx.failed.take() {
        return Err(e);
    }
    Ok(Imported {
        warnings: cx.warnings.list(),
        content: Content {
            blocks,
            header,
            footer,
            page,
            comments: comments.list,
        },
    })
}

/// The document's sections: each ends at a `sectPr`, which says how it's laid out.
struct Sections<'a, 'i> {
    /// Each section's properties and how many paragraphs it has.
    list: Vec<(Node<'a, 'i>, usize)>,
}

impl<'a, 'i> Sections<'a, 'i> {
    fn find(body: Node<'a, 'i>) -> Self {
        let mut list: Vec<(Node, usize)> = Vec::new();
        let mut count = 0;
        for n in body.descendants() {
            match n.local() {
                "p" => count += 1,
                "sectPr"
                    if n.parent()
                        .is_some_and(|p| matches!(p.local(), "pPr" | "body")) =>
                {
                    list.push((n, count));
                    count = 0;
                }
                _ => {}
            }
        }
        Sections { list }
    }

    /// The editor has one page setup for the whole document: the longest section's.
    fn chosen_index(&self) -> Option<usize> {
        // The first of equally long ones.
        (0..self.list.len()).rev().max_by_key(|&i| self.list[i].1)
    }

    fn chosen(&self) -> Option<Node<'a, 'i>> {
        Some(self.list[self.chosen_index()?].0)
    }

    /// For each section, whether the one after it starts on a new page.
    fn breaks(&self) -> Vec<bool> {
        self.list
            .iter()
            .skip(1)
            .map(|(n, _)| !matches!(n.val("type"), Some("continuous" | "nextColumn")))
            .collect()
    }

    /// The relationship id of the chosen section's header or footer. A section without one
    /// has the one of the section before.
    fn reference(&self, kind: &str) -> Option<&'a str> {
        self.list[..=self.chosen_index()?]
            .iter()
            .rev()
            .find_map(|(n, _)| {
                n.kids()
                    .find(|r| r.local() == kind && matches!(r.attr("type"), None | Some("default")))
                    .and_then(|r| r.rel("id"))
            })
    }

    fn warn(&self, even: bool, warnings: &Warnings) {
        let setups: Vec<Option<PageSetup>> =
            self.list.iter().map(|(n, _)| page_setup(*n)).collect();
        let columns = self.list.iter().any(|(n, _)| {
            n.child("cols")
                .is_some_and(|c| c.num("num").is_some_and(|n| n > 1.0))
        });
        if columns || setups.windows(2).any(|w| w[0] != w[1]) {
            warnings.add(Warning::Sections);
        }
        let variant = |kind: &str| {
            self.list.iter().any(|(n, _)| {
                n.kids().any(|r| {
                    matches!(r.local(), "headerReference" | "footerReference")
                        && r.attr("type") == Some(kind)
                })
            })
        };
        let title = self
            .list
            .iter()
            .any(|(n, _)| n.flag("titlePg") == Some(true));
        if (title && variant("first")) || (even && variant("even")) {
            warnings.add(Warning::HeaderVariants);
        }
    }
}

/// `None` if it's missing or leaves no room for text.
fn page_setup(sect: Node) -> Option<PageSetup> {
    let size = sect.child("pgSz")?;
    let len = |n: Node, name: &str| twips(n.attr(name)?);
    let d = PageSetup::default();
    let mut p = PageSetup {
        width: len(size, "w")?,
        height: len(size, "h")?,
        ..d
    };
    if let Some(m) = sect.child("pgMar") {
        // A negative margin means "exactly this": the header may overlap the text.
        let margin = |names: [&str; 2], default: f32| {
            names
                .iter()
                .find_map(|n| len(m, n))
                .map_or(default, f32::abs)
        };
        p.margin_top = margin(["top", "top"], d.margin_top);
        p.margin_bottom = margin(["bottom", "bottom"], d.margin_bottom);
        p.margin_right = margin(["right", "end"], d.margin_right);
        p.margin_left =
            margin(["left", "start"], d.margin_left) + len(m, "gutter").unwrap_or(0.0).max(0.0);
    }
    (p.is_valid() && p.width <= 1584.0 && p.height <= 1584.0).then_some(p)
}

/// What the whole import shares.
struct Cx<'a, 'i> {
    zip: &'a Zip<'a>,
    styles: Styles,
    theme: Theme,
    numbering: Numbering,
    /// The editor's default fonts, lower case.
    fonts: Vec<String>,
    size: f32,
    column: Column,
    /// Footnotes and endnotes by kind and Word's id, with the part they're in.
    notes: HashMap<(&'static str, &'a str), (Node<'a, 'i>, &'a Part)>,
    /// Index of the comment with Word's id.
    comments: HashMap<String, usize>,
    /// Comments whose range has started.
    started: RefCell<HashSet<usize>>,
    /// By part name; `None`: can't be used.
    pictures: RefCell<HashMap<String, Option<ImageData>>>,
    picture_bytes: Cell<usize>,
    /// Why the import has to stop. Checked at the end: the walk just stops adding.
    failed: RefCell<Option<ImportError>>,
    warnings: Warnings,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Region {
    Body,
    Cell,
    /// Header or footer.
    Margin,
    Note,
}

/// A field being read: `begin`, its instruction, `separate`, what it shows, `end`.
struct Field {
    instruction: String,
    /// Reading what it shows.
    shows: bool,
    link: Option<String>,
    /// What it shows is replaced by a field of the editor's.
    replaced: bool,
}

enum Instruction {
    Field(FieldKind),
    Link(String),
    /// Nothing the editor has: what it shows is kept as text.
    Other,
}

fn instruction(s: &str) -> Instruction {
    let mut words = s.split_whitespace();
    match words.next().map(str::to_ascii_uppercase).as_deref() {
        Some("PAGE") => Instruction::Field(FieldKind::PageNumber),
        Some("NUMPAGES" | "SECTIONPAGES") => Instruction::Field(FieldKind::PageCount),
        Some("HYPERLINK") => {
            // HYPERLINK "url" \l "place": without a URL it's a link inside the document.
            let first = words.next().unwrap_or_default();
            let url = match first.strip_prefix('"') {
                Some(_) => s.split('"').nth(1).unwrap_or_default(),
                None => first,
            };
            if url.is_empty() || url.starts_with('\\') {
                Instruction::Other
            } else {
                Instruction::Link(url.to_owned())
            }
        }
        _ => Instruction::Other,
    }
}

/// Part of a paragraph: a line or page break inside one starts another, as the editor has
/// neither.
#[derive(Default)]
struct Piece {
    text: String,
    chars: usize,
    runs: Vec<FormatRun>,
    objects: Vec<(usize, ContentObject)>,
    comments: Vec<CommentEnd>,
    /// Starts after a page break.
    page: bool,
}

/// A paragraph being read.
struct Para {
    pieces: Vec<Piece>,
    /// The paragraph style's run properties.
    style: RProps,
    name: StyleName,
    /// What follows the paragraph: the text of text boxes in it.
    after: Vec<Out>,
    /// A note's number was just read: the space after it isn't part of the text.
    skip_space: bool,
}

impl Para {
    fn piece(&mut self) -> &mut Piece {
        if self.pieces.is_empty() {
            self.pieces.push(Piece::default());
        }
        let last = self.pieces.len() - 1;
        &mut self.pieces[last]
    }

    fn push(&mut self, text: &str, f: CharFormat) {
        let p = self.piece();
        let n = text.chars().count();
        let range = p.chars..p.chars + n;
        p.text.push_str(text);
        p.chars += n;
        match p.runs.last_mut() {
            Some(r) if r.format == f && r.range.end == range.start => r.range.end = range.end,
            _ if f != CharFormat::default() => p.runs.push(FormatRun { range, format: f }),
            _ => {}
        }
    }

    fn object(&mut self, o: ContentObject, f: CharFormat) {
        let at = self.piece().chars;
        self.piece().objects.push((at, o));
        self.push(&IMAGE_PLACEHOLDER.to_string(), f);
    }
}

enum Out {
    Paragraph {
        p: ContentParagraph,
        style: Option<String>,
        contextual: bool,
    },
    Table(Vec<Vec<Vec<ContentParagraph>>>),
}

struct Walker<'c, 'a, 'i> {
    cx: &'c Cx<'a, 'i>,
    part: &'a Part,
    region: Region,
    depth: u32,
    /// The style of the table this is a cell of.
    table: Option<&'c Style>,
    out: Vec<Out>,
    fields: Vec<Field>,
    /// Text of a paragraph whose end was deleted: it continues in the next one.
    carry: Vec<Piece>,
    /// The next paragraph starts on a new page.
    break_next: bool,
    /// Comment range ends met between paragraphs, for the next one.
    pending: Vec<(usize, bool)>,
    /// For each section, whether it ends with a page break.
    breaks: Vec<bool>,
    section: usize,
    /// The checklist the last paragraph was in.
    checklist: Option<u64>,
}

impl<'c, 'a, 'i> Walker<'c, 'a, 'i> {
    fn new(cx: &'c Cx<'a, 'i>, part: &'a Part, region: Region, depth: u32) -> Self {
        Walker {
            cx,
            part,
            region,
            depth,
            table: None,
            out: Vec::new(),
            fields: Vec::new(),
            carry: Vec::new(),
            break_next: false,
            pending: Vec::new(),
            breaks: Vec::new(),
            section: 0,
            checklist: None,
        }
    }

    fn warn(&self, w: Warning) {
        self.cx.warnings.add(w);
    }

    /// Goes a level deeper, or stops the import if that's too deep.
    fn enter(&mut self) -> bool {
        if self.depth >= MAX_DEPTH {
            let e = ImportError::Damaged("it's nested too deeply".into());
            *self.cx.failed.borrow_mut() = Some(e);
        }
        if self.cx.failed.borrow().is_some() {
            return false;
        }
        self.depth += 1;
        true
    }

    fn blocks(&mut self, parent: Node<'a, 'i>) {
        if !self.enter() {
            return;
        }
        for n in parent.kids() {
            match n.local() {
                "p" => self.paragraph(n),
                "tbl" => self.table(n),
                "sdt" | "sdtContent" | "customXml" | "smartTag" => self.blocks(n),
                "ins" | "moveTo" => {
                    self.warn(Warning::TrackedChanges);
                    self.blocks(n);
                }
                "del" | "moveFrom" => self.warn(Warning::TrackedChanges),
                "AlternateContent" => {
                    if let Some(c) = choice(n) {
                        self.blocks(c);
                    }
                }
                "altChunk" => self.warn(Warning::Shapes),
                "commentRangeStart" => self.mark(n, true, None),
                "commentRangeEnd" => self.mark(n, false, None),
                _ => {}
            }
        }
        self.depth -= 1;
    }

    /// A comment range's start or end, in a paragraph or between two.
    fn mark(&mut self, n: Node, start: bool, para: Option<&mut Para>) {
        let Some(&comment) = n.attr("id").and_then(|id| self.cx.comments.get(id)) else {
            return;
        };
        if start {
            self.cx.started.borrow_mut().insert(comment);
        }
        if let Some(para) = para {
            let p = para.piece();
            let offset = p.chars;
            p.comments.push(CommentEnd {
                comment,
                offset,
                start,
            });
            return;
        }
        // An end between paragraphs is the end of the one before.
        match self.out.last_mut() {
            Some(Out::Paragraph { p, .. }) if !start => p.comments.push(CommentEnd {
                comment,
                offset: p.text.chars().count(),
                start,
            }),
            _ => self.pending.push((comment, start)),
        }
    }

    fn paragraph(&mut self, n: Node<'a, 'i>) {
        let cx = self.cx;
        let props = n.child("pPr");
        let direct = PProps::parse(props);
        let id = cx.styles.paragraph_id(props.and_then(|p| p.val("pStyle")));
        let style = id.and_then(|id| cx.styles.get(id));

        // Everything under the paragraph's own properties, with and without its style.
        let mut under = cx.styles.defaults_p.clone();
        if let Some(t) = self.table {
            under.apply(&t.p);
        }
        let mut p = under.clone();
        if let Some(s) = style {
            p.apply(&s.p);
        }
        let mut with_own = p.clone();
        with_own.apply(&direct);
        let item = cx.numbering.item(&with_own, id, &cx.styles);
        if let Some(item) = &item {
            if direct.num.is_some() {
                p.apply_indents(&item.level.p);
            } else {
                // A list that comes with the style: the style's own indents win.
                under.apply_indents(&item.level.p);
                if let Some(s) = style {
                    under.apply(&s.p);
                }
                p = under;
            }
        }
        p.apply(&direct);

        let mut para = Para {
            pieces: std::mem::take(&mut self.carry),
            style: style.map(|s| s.r.clone()).unwrap_or_default(),
            name: match (direct.outline, style) {
                (Some(level), Some(s)) if s.name == StyleName::Normal => {
                    crate::styles::heading(level).unwrap_or_default()
                }
                (_, Some(s)) => s.name,
                _ => StyleName::Normal,
            },
            after: Vec::new(),
            skip_space: false,
        };
        for (comment, start) in std::mem::take(&mut self.pending) {
            let piece = para.piece();
            let offset = piece.chars;
            piece.comments.push(CommentEnd {
                comment,
                offset,
                start,
            });
        }
        para.piece();
        self.inline(n, &mut para, None);

        let mark = props.and_then(|p| p.child("rPr"));
        let ends_section = props.is_some_and(|p| p.child("sectPr").is_some());
        if mark.is_some_and(|r| r.child("del").is_some() || r.child("moveFrom").is_some())
            && !ends_section
        {
            self.warn(Warning::TrackedChanges);
            self.carry = para.pieces;
            self.out.append(&mut para.after);
            return;
        }
        if p.shaded == Some(true) {
            self.warn(Warning::Shading);
        }
        if p.tabs == Some(true) && para.pieces.iter().any(|p| p.text.contains('\t')) {
            self.warn(Warning::TabStops);
        }
        let section_break = ends_section && {
            self.section += 1;
            self.breaks.get(self.section - 1).copied().unwrap_or(false)
        };
        let size = cx
            .styles
            .run(
                self.table.map(|t| &t.r),
                &para.style,
                None,
                &RProps::default(),
            )
            .size
            .unwrap_or(10.0);
        let format = self.paragraph_format(&p, para.name, item, size);
        self.add(para, format, id, p.contextual == Some(true), section_break);
    }

    fn paragraph_format(
        &mut self,
        p: &PProps,
        style: StyleName,
        item: Option<Item>,
        size: f32,
    ) -> ParagraphFormat {
        let list = item.and_then(|i| {
            let kind = i.level.kind?;
            if kind == ListKind::Number && !i.same {
                self.warn(Warning::Numbering);
            }
            // Ticked and unticked items have different markers, so in Word different lists.
            let id = match (kind, self.checklist) {
                (ListKind::Check, Some(id)) => id,
                _ => i.list,
            };
            Some(ListFormat {
                kind,
                level: i.depth,
                id,
                checked: i.level.checked,
            })
        });
        self.checklist = list.filter(|l| l.kind == ListKind::Check).map(|l| l.id);
        let look = style.look();
        // In the editor no space of its own means the style's. Next to nothing does too.
        let space = |own: Option<f32>, style: f32| {
            let own = own.unwrap_or(0.0);
            if (own - style).abs() < 0.05 {
                0.0
            } else {
                own.max(0.01)
            }
        };
        // The natural height of a line is about 1.2 times its font's size.
        let natural = size * 1.2;
        let line = match p.line {
            None => 1.0,
            Some(LineHeight::Multiple(m)) => m,
            Some(LineHeight::Exactly(h)) => h / natural,
            Some(LineHeight::AtLeast(h)) => (h / natural).max(1.0),
        };
        if !matches!(p.line, None | Some(LineHeight::Multiple(_))) && (line - 1.0).abs() > 0.02 {
            self.warn(Warning::LineHeights);
        }
        let (list_start, list_first) = list.map_or((0.0, 0.0), |l| list_indent(l.level));
        // Thousandths of a point are rounding.
        let round = |v: f32| (v.clamp(-1584.0, 1584.0) * 1000.0).round() / 1000.0 + 0.0;
        ParagraphFormat {
            align: p.align.unwrap_or_default(),
            line_spacing: round(line.clamp(0.25, 20.0)),
            space_before: space(p.before, look.space_before),
            space_after: space(p.after, look.space_after),
            indent_start: round(p.start.unwrap_or(0.0) - list_start),
            indent_end: round(p.end.unwrap_or(0.0)),
            indent_first: round(p.first.unwrap_or(0.0) - list_first),
            list,
            style,
            page_break_before: p.page_break == Some(true),
        }
    }

    /// Adds a finished paragraph: its pieces as paragraphs of their own.
    fn add(
        &mut self,
        mut para: Para,
        format: ParagraphFormat,
        style: Option<&str>,
        contextual: bool,
        section_break: bool,
    ) {
        let breaks = format.page_break_before || std::mem::take(&mut self.break_next);
        para.pieces[0].page = breaks;
        // Nothing before a page break: the break is all there was, unless the empty line is
        // itself on a page of its own.
        if para.pieces.len() > 1 && para.pieces[0].chars == 0 && para.pieces[1].page && !breaks {
            let first = para.pieces.remove(0);
            let moved = first.comments.into_iter();
            para.pieces[0].comments.splice(0..0, moved);
        }
        // Nothing after one: what's next starts the page.
        let last = para.pieces.len() - 1;
        if para.pieces[last].chars == 0
            && ((last > 0 && para.pieces[last].page)
                || (last == 0 && para.pieces[0].page && !breaks)
                || (last == 0 && section_break && !breaks))
        {
            let gone = para.pieces.remove(last);
            self.break_next |= gone.page;
            for c in gone.comments {
                match para.pieces.last_mut() {
                    Some(p) => p.comments.push(CommentEnd {
                        offset: p.chars,
                        ..c
                    }),
                    None => self.pending.push((c.comment, c.start)),
                }
            }
        }
        self.break_next |= section_break;

        let (list_start, _) = format.list.map_or((0.0, 0.0), |l| list_indent(l.level));
        let n = para.pieces.len();
        // Zero, where the style has some.
        let none = |style: f32| if style == 0.0 { 0.0 } else { 0.01 };
        let look = format.style.look();
        for (i, piece) in para.pieces.into_iter().enumerate() {
            let mut f = format;
            f.page_break_before = piece.page;
            if i > 0 {
                // More of the same paragraph: no marker or first line indent again.
                f.space_before = none(look.space_before);
                f.list = None;
                f.indent_start += list_start;
                f.indent_first = 0.0;
            }
            if i + 1 < n {
                f.space_after = none(look.space_after);
            }
            self.out.push(Out::Paragraph {
                p: ContentParagraph {
                    text: piece.text,
                    runs: piece.runs,
                    format: f,
                    objects: piece.objects,
                    comments: piece.comments,
                },
                style: style.map(str::to_owned),
                contextual,
            });
        }
        self.out.append(&mut para.after);
    }

    /// What's in a paragraph, or in something in one.
    fn inline(&mut self, parent: Node<'a, 'i>, para: &mut Para, link: Option<&str>) {
        if !self.enter() {
            return;
        }
        for n in parent.kids() {
            match n.local() {
                "r" => self.run(n, para, link),
                "hyperlink" => {
                    // Without a target it's a link inside the document, which the editor
                    // doesn't have.
                    let url = n
                        .rel("id")
                        .and_then(|id| self.part.rels.get(id))
                        .filter(|r| r.external)
                        .map(|r| match n.attr("anchor") {
                            Some(a) if !r.target.contains('#') => format!("{}#{a}", r.target),
                            _ => r.target.clone(),
                        });
                    self.inline(n, para, url.as_deref().and_then(web).or(link));
                }
                "fldSimple" => match instruction(n.attr("instr").unwrap_or_default()) {
                    Instruction::Field(kind) if self.region == Region::Margin => {
                        let f = n
                            .child("r")
                            .map(|r| self.run_format(r, para, "1", link))
                            .unwrap_or_default();
                        para.object(ContentObject::Field(kind), f);
                    }
                    Instruction::Link(url) => self.inline(n, para, web(&url).or(link)),
                    _ => self.inline(n, para, link),
                },
                "smartTag" | "customXml" | "sdt" | "sdtContent" | "bdo" | "dir" => {
                    self.inline(n, para, link);
                }
                "ins" | "moveTo" => {
                    self.warn(Warning::TrackedChanges);
                    self.inline(n, para, link);
                }
                "del" | "moveFrom" => self.warn(Warning::TrackedChanges),
                "AlternateContent" => {
                    if let Some(c) = choice(n) {
                        self.inline(c, para, link);
                    }
                }
                "commentRangeStart" => self.mark(n, true, Some(para)),
                "commentRangeEnd" => self.mark(n, false, Some(para)),
                "oMath" | "oMathPara" => {
                    self.warn(Warning::Equations);
                    let text: String = n.all("t").filter_map(|t| t.text()).collect();
                    para.push(&clean(&text), CharFormat::default());
                }
                _ => {}
            }
        }
        self.depth -= 1;
    }

    /// A run's properties from every layer.
    fn run_props(&self, run: Node, para: &Para) -> RProps {
        let own = run.child("rPr");
        let character = own
            .and_then(|r| r.val("rStyle"))
            .and_then(|id| self.cx.styles.get(id));
        self.cx.styles.run(
            self.table.map(|t| &t.r),
            &para.style,
            character.map(|s| &s.r),
            &RProps::parse(own, &self.cx.theme),
        )
    }

    fn run_format(&self, run: Node, para: &Para, text: &str, link: Option<&str>) -> CharFormat {
        self.format(&self.run_props(run, para), para.name, text, link)
    }

    /// The editor's format for `text` with these properties: only what differs from how the
    /// text would look anyway.
    fn format(&self, r: &RProps, style: StyleName, text: &str, link: Option<&str>) -> CharFormat {
        let look = style.look();
        let complex = r.complex == Some(true);
        let cjk = text
            .chars()
            .find(|c| c.is_alphanumeric())
            .is_some_and(|c| matches!(c as u32, 0x1100..=0x11FF | 0x2E80..=0x9FFF | 0xAC00..=0xD7FF | 0xF900..=0xFAFF | 0x20000..=0x3FFFF));
        let font = if complex {
            &r.font_cs
        } else if cjk && r.font_ea.is_some() {
            &r.font_ea
        } else {
            &r.font
        };
        let size = r
            .size_cs
            .filter(|_| complex)
            .or(r.size)
            // Word's size where a file doesn't say.
            .unwrap_or(10.0);
        let usual = look.size.unwrap_or(if self.region == Region::Note {
            10.0
        } else {
            self.cx.size
        });
        let highlight = r
            .highlight
            .clone()
            .flatten()
            .or_else(|| r.shade.clone().flatten())
            .filter(|c| c != "#ffffff");
        let mut color = r.color.clone().flatten();
        if link.is_some() && (r.link_color || color.as_deref().is_some_and(usual_link_color)) {
            color = None;
        } else if highlight.is_none() && color.as_deref().is_some_and(near_white) {
            // White on a dark cell or banner, which the editor has no background for: it
            // would be there but nobody could see it.
            self.warn(Warning::Shading);
            color = None;
        } else if let Some(own) = look.color {
            color = match color {
                Some(c) if c == format!("#{own:06x}") => None,
                Some(c) => Some(c),
                None => Some("#000000".into()),
            };
        }
        if r.effects == Some(true) {
            self.warn(Warning::TextEffects);
        }
        CharFormat {
            bold: r.bold == Some(true),
            italic: r.italic == Some(true) && !look.italic,
            size: ((size - usual).abs() > 0.01).then_some(size),
            font: font
                .clone()
                .filter(|f| !self.cx.fonts.contains(&f.to_lowercase())),
            underline: r.underline == Some(true) && link.is_none(),
            strike: r.strike == Some(true),
            color,
            highlight,
            script: r.script.unwrap_or(Script::Normal),
            link: link.map(str::to_owned),
        }
    }

    fn run(&mut self, run: Node<'a, 'i>, para: &mut Para, link: Option<&str>) {
        if !self.enter() {
            return;
        }
        let props = self.run_props(run, para);
        self.run_content(run, &props, para, link);
        self.depth -= 1;
    }

    fn run_content(
        &mut self,
        run: Node<'a, 'i>,
        props: &RProps,
        para: &mut Para,
        link: Option<&str>,
    ) {
        for n in run.kids() {
            // Fields go on even where the text is hidden.
            match n.local() {
                "fldChar" => {
                    self.field_char(n, props, para);
                    continue;
                }
                "instrText" => {
                    if let Some(f) = self.fields.last_mut().filter(|f| !f.shows) {
                        f.instruction.push_str(n.text().unwrap_or_default());
                    }
                    continue;
                }
                _ => {}
            }
            if self.fields.iter().any(|f| !f.shows || f.replaced) {
                continue;
            }
            if props.hidden == Some(true) {
                if matches!(n.local(), "t" | "drawing" | "pict" | "sym") {
                    self.warn(Warning::HiddenText);
                }
                continue;
            }
            let in_field = self.fields.iter().rev().find_map(|f| f.link.clone());
            let link = in_field.as_deref().or(link);
            match n.local() {
                "t" => {
                    let text = n.text().unwrap_or_default();
                    // Without `xml:space` the spaces around it are only the file's own.
                    let text = if n.attr("space") == Some("preserve") {
                        text
                    } else {
                        text.trim_matches([' ', '\t', '\n', '\r'])
                    };
                    self.text(text, props, para, link);
                }
                "tab" | "ptab" => self.text("\t", props, para, link),
                "noBreakHyphen" => self.text("\u{2011}", props, para, link),
                "softHyphen" => self.text("\u{AD}", props, para, link),
                "cr" => para.pieces.push(Piece::default()),
                "br" => para.pieces.push(Piece {
                    page: n.attr("type") == Some("page"),
                    ..Default::default()
                }),
                "sym" => {
                    let code = n
                        .attr("char")
                        .and_then(|c| u32::from_str_radix(c, 16).ok())
                        .unwrap_or(0);
                    let font = n.attr("font").unwrap_or_default();
                    let c = symbol(font, code).unwrap_or_else(|| {
                        self.warn(Warning::Symbols);
                        '□'
                    });
                    self.text(&c.to_string(), props, para, link);
                }
                "drawing" => self.drawing(n, props, para),
                "pict" | "object" => self.old_drawing(n, props, para),
                "footnoteReference" => self.note("footnotes", n, para),
                "endnoteReference" => self.note("endnotes", n, para),
                "footnoteRef" | "endnoteRef" => para.skip_space = true,
                "commentReference" => self.comment_reference(n, para),
                "AlternateContent" => {
                    if let Some(c) = choice(n) {
                        if self.enter() {
                            self.run_content(c, props, para, link);
                            self.depth -= 1;
                        }
                    }
                }
                // Text with its reading above it: the text.
                "ruby" => {
                    if let Some(base) = n.child("rubyBase") {
                        self.inline(base, para, link);
                    }
                }
                _ => {}
            }
        }
    }

    fn field_char(&mut self, n: Node, props: &RProps, para: &mut Para) {
        match n.attr("fldCharType") {
            Some("begin") => self.fields.push(Field {
                instruction: String::new(),
                shows: false,
                link: None,
                replaced: false,
            }),
            Some("separate" | "end") => {
                let hidden = self
                    .fields
                    .iter()
                    .rev()
                    .skip(1)
                    .any(|f| !f.shows || f.replaced);
                let Some(f) = self.fields.last_mut() else {
                    return;
                };
                let mut kind = None;
                if !f.shows {
                    f.shows = true;
                    match instruction(&f.instruction) {
                        Instruction::Field(k) if self.region == Region::Margin => {
                            f.replaced = true;
                            kind = Some(k);
                        }
                        Instruction::Link(url) => f.link = web(&url).map(str::to_owned),
                        _ => {}
                    }
                }
                if n.attr("fldCharType") == Some("end") {
                    self.fields.pop();
                }
                if let Some(kind) = kind.filter(|_| !hidden) {
                    let f = self.format(props, para.name, "1", None);
                    para.object(ContentObject::Field(kind), f);
                }
            }
            _ => {}
        }
    }

    fn text(&mut self, text: &str, props: &RProps, para: &mut Para, link: Option<&str>) {
        let mut text = clean(text);
        if para.skip_space && !text.is_empty() {
            para.skip_space = false;
            if text.starts_with([' ', '\t']) {
                text.remove(0);
            }
        }
        // Letters typed in a symbol font, at the codes Word stores them at.
        if text.chars().any(|c| ('\u{F020}'..='\u{F0FF}').contains(&c)) {
            let font = props.font.as_deref().unwrap_or_default();
            text = text
                .chars()
                .map(|c| match c {
                    '\u{F020}'..='\u{F0FF}' => symbol(font, c as u32).unwrap_or_else(|| {
                        self.warn(Warning::Symbols);
                        '□'
                    }),
                    c => c,
                })
                .collect();
        }
        if !text.is_empty() {
            let f = self.format(props, para.name, &text, link);
            para.push(&text, f);
        }
    }

    /// The number of a comment. Some programs mark nothing else: the comment is then on the
    /// character before it.
    fn comment_reference(&mut self, n: Node, para: &mut Para) {
        let Some(&comment) = n.attr("id").and_then(|id| self.cx.comments.get(id)) else {
            return;
        };
        if !self.cx.started.borrow_mut().insert(comment) {
            return;
        }
        let p = para.piece();
        let end = p.chars;
        for (offset, start) in [(end.saturating_sub(1), true), (end, false)] {
            p.comments.push(CommentEnd {
                comment,
                offset,
                start,
            });
        }
    }

    fn note(&mut self, kind: &'static str, n: Node<'a, 'i>, para: &mut Para) {
        // Only the document's text has notes.
        if !matches!(self.region, Region::Body | Region::Cell) {
            return;
        }
        let Some((note, part)) = n.attr("id").and_then(|id| self.cx.notes.get(&(kind, id))) else {
            return;
        };
        if kind == "endnotes" {
            self.warn(Warning::Endnotes);
        }
        let mut w = Walker::new(self.cx, part, Region::Note, self.depth);
        w.blocks(*note);
        let paras = w.paragraphs();
        para.object(ContentObject::Footnote(paras), CharFormat::default());
    }

    /// A picture file as the editor can use it.
    fn picture(&self, rel: Option<&str>) -> Option<ImageData> {
        let cx = self.cx;
        let found = rel
            .and_then(|id| self.part.rels.get(id))
            // A linked picture isn't in the file, and nothing is fetched from elsewhere.
            .filter(|r| !r.external)
            .and_then(|r| {
                let mut seen = cx.pictures.borrow_mut();
                if !seen.contains_key(&r.target) {
                    let bytes = match cx.zip.read(&r.target) {
                        Err(ImportError::TooLarge) => {
                            *cx.failed.borrow_mut() = Some(ImportError::TooLarge);
                            None
                        }
                        read => read.ok().flatten(),
                    };
                    seen.insert(r.target.clone(), bytes.and_then(drawing::picture));
                }
                let data = seen.get(&r.target)?.as_ref()?;
                let total = cx.picture_bytes.get() + data.bytes.len();
                if total > MAX_PICTURES {
                    *cx.failed.borrow_mut() = Some(ImportError::TooLarge);
                    return None;
                }
                cx.picture_bytes.set(total);
                Some(data.clone())
            });
        if found.is_none() {
            self.warn(Warning::Pictures);
        }
        found
    }

    fn add_picture(&self, data: ImageData, image: ImageProps, props: &RProps, para: &mut Para) {
        // A picture's line can be taller with a larger font, so it keeps its size.
        let f = CharFormat {
            size: self.format(props, para.name, "", None).size,
            ..Default::default()
        };
        para.object(ContentObject::Image(Box::new(data), image), f);
    }

    fn drawing(&mut self, n: Node<'a, 'i>, props: &RProps, para: &mut Para) {
        for frame in n.kids() {
            let outside_boxes = |x: &Node| {
                !x.ancestors()
                    .take_while(|a| *a != frame)
                    .any(|a| a.local() == "txbxContent")
            };
            let pics: Vec<Node> = frame.all("pic").filter(outside_boxes).collect();
            let text = self.text_boxes(frame, para);
            let grouped = frame.all("grpSpPr").next().is_some();
            if grouped || (pics.is_empty() && !text) {
                self.warn(Warning::Shapes);
            }
            for pic in pics {
                let blip = pic.child("blipFill").and_then(|f| f.child("blip"));
                let Some(data) = self.picture(blip.and_then(|b| b.rel("embed"))) else {
                    continue;
                };
                let cx = self.cx;
                let image = drawing::props(frame, pic, &data, grouped, cx.column, &cx.warnings);
                self.add_picture(data, image, props, para);
            }
        }
    }

    /// VML, which Word wrote before 2007 and still writes for embedded objects.
    fn old_drawing(&mut self, n: Node<'a, 'i>, props: &RProps, para: &mut Para) {
        let text = self.text_boxes(n, para);
        let pictures: Vec<Node> = n.all("imagedata").collect();
        if n.local() == "object" || (pictures.is_empty() && !text) {
            self.warn(Warning::Shapes);
        }
        for i in pictures {
            let Some(data) = self.picture(i.rel("id")) else {
                continue;
            };
            let size = i.parent_element().and_then(drawing::vml_size);
            let (width, height) = size.unwrap_or_else(|| drawing::natural_size(&data));
            let image = ImageProps {
                width: width.clamp(1.0, 5000.0),
                height: height.clamp(1.0, 5000.0),
                alt: i
                    .parent_element()
                    .and_then(|s| s.attr("alt"))
                    .unwrap_or_default()
                    .to_owned(),
                ..Default::default()
            };
            self.add_picture(data, image, props, para);
        }
    }

    /// Text boxes in a drawing: their text goes after the paragraph. Whether there were any.
    fn text_boxes(&mut self, drawing: Node<'a, 'i>, para: &mut Para) -> bool {
        let boxes: Vec<Node> = drawing
            .all("txbxContent")
            .filter(|b| {
                // One inside another comes with it.
                !b.ancestors()
                    .skip(1)
                    .take_while(|a| *a != drawing)
                    .any(|a| a.local() == "txbxContent")
            })
            .collect();
        for b in &boxes {
            self.warn(Warning::TextBoxes);
            let mut w = Walker::new(self.cx, self.part, self.region, self.depth);
            w.table = self.table;
            w.blocks(*b);
            w.close();
            para.after.append(&mut w.out);
        }
        !boxes.is_empty()
    }

    fn table(&mut self, t: Node<'a, 'i>) {
        if !self.enter() {
            return;
        }
        let cx = self.cx;
        let mut rows = Vec::new();
        wrapped(t, "tr", 0, &mut rows);
        let props = t.child("tblPr");
        let style = cx.styles.table(props.and_then(|p| p.val("tblStyle")));
        if self.region != Region::Body {
            // Only the document's text has tables: the cells' paragraphs, one after another.
            self.warn(Warning::NestedTables);
            for row in rows {
                let mut cells = Vec::new();
                wrapped(row, "tc", 0, &mut cells);
                for c in cells {
                    let mut w = Walker::new(cx, self.part, self.region, self.depth);
                    w.table = style;
                    w.blocks(c);
                    w.close();
                    self.out.append(&mut w.out);
                }
            }
            self.depth -= 1;
            return;
        }

        let mut out: Vec<Vec<Vec<ContentParagraph>>> = Vec::new();
        for row in rows {
            let of_row = row.child("trPr");
            if of_row.is_some_and(|p| p.child("del").is_some()) {
                self.warn(Warning::TrackedChanges);
                continue;
            }
            let before = of_row
                .and_then(|p| p.val("gridBefore"))
                .and_then(|v| v.trim().parse::<usize>().ok())
                .unwrap_or(0);
            let mut line = vec![Vec::new(); before.min(MAX_COLUMNS)];
            let mut cells = Vec::new();
            wrapped(row, "tc", 0, &mut cells);
            for c in cells {
                if line.len() >= MAX_COLUMNS {
                    break;
                }
                let of_cell = c.child("tcPr");
                let span = of_cell
                    .and_then(|p| p.val("gridSpan"))
                    .and_then(|v| v.trim().parse::<usize>().ok())
                    .unwrap_or(1)
                    .clamp(1, MAX_COLUMNS - line.len());
                // The lower cells of a tall one have nothing of their own.
                let covered = of_cell
                    .and_then(|p| p.child("vMerge"))
                    .is_some_and(|m| m.attr("val") != Some("restart"));
                if span > 1 || covered {
                    self.warn(Warning::MergedCells);
                }
                let shaded = of_cell
                    .and_then(|p| p.child("shd"))
                    .and_then(|s| hex(s.attr("fill")?))
                    .is_some_and(|c| c != "#ffffff");
                if shaded {
                    self.warn(Warning::Shading);
                }
                let mut paras = Vec::new();
                if !covered {
                    let mut w = Walker::new(cx, self.part, Region::Cell, self.depth);
                    w.table = style;
                    w.blocks(c);
                    paras = w.paragraphs();
                }
                line.push(paras);
                line.extend(std::iter::repeat_with(Vec::new).take(span - 1));
            }
            if !line.is_empty() {
                out.push(line);
            }
        }
        // The editor draws every table with lines and columns of one width.
        let widths: Vec<f32> = t
            .child("tblGrid")
            .iter()
            .flat_map(|g| g.kids())
            .filter(|c| c.local() == "gridCol")
            .filter_map(|c| twips(c.attr("w")?))
            .collect();
        let widest = widths.iter().copied().fold(0.0, f32::max);
        let uneven = widths.iter().any(|w| *w < widest * 0.9);
        let lines = props
            .and_then(|p| p.child("tblBorders"))
            .map(draws)
            .unwrap_or_else(|| style.is_some_and(|s| s.borders));
        if uneven || !lines {
            self.warn(Warning::Shading);
        }
        if !out.is_empty() {
            if std::mem::take(&mut self.break_next) {
                // A table can't start a page by itself.
                self.empty_page_start();
            }
            self.checklist = None;
            self.out.push(Out::Table(out));
        }
        self.depth -= 1;
    }

    fn empty_page_start(&mut self) {
        self.out.push(Out::Paragraph {
            p: ContentParagraph {
                format: ParagraphFormat {
                    page_break_before: true,
                    ..Default::default()
                },
                ..Default::default()
            },
            style: None,
            contextual: false,
        });
    }

    /// Deals with what was left for a next paragraph that didn't come.
    fn close(&mut self) {
        if !self.carry.is_empty() {
            let para = Para {
                pieces: std::mem::take(&mut self.carry),
                style: RProps::default(),
                name: StyleName::Normal,
                after: Vec::new(),
                skip_space: false,
            };
            if para.pieces.iter().any(|p| p.chars > 0) {
                self.add(para, ParagraphFormat::default(), None, false, false);
            }
        }
        if std::mem::take(&mut self.break_next) {
            self.empty_page_start();
        }
        for (comment, start) in std::mem::take(&mut self.pending) {
            if let Some(Out::Paragraph { p, .. }) = self.out.last_mut() {
                let offset = p.text.chars().count();
                p.comments.push(CommentEnd {
                    comment,
                    offset,
                    start,
                });
            }
        }
        // No space between neighbours of one style that ask for none.
        for i in 1..self.out.len() {
            let (above, below) = self.out.split_at_mut(i);
            let (
                Some(Out::Paragraph {
                    p: a,
                    style: sa,
                    contextual: ca,
                }),
                Some(Out::Paragraph {
                    p: b,
                    style: sb,
                    contextual: cb,
                }),
            ) = (above.last_mut(), below.first_mut())
            else {
                continue;
            };
            if sa != sb {
                continue;
            }
            let none = |style: f32| if style == 0.0 { 0.0 } else { 0.01 };
            if *ca {
                a.format.space_after = none(a.format.style.look().space_after);
            }
            if *cb {
                b.format.space_before = none(b.format.style.look().space_before);
            }
        }
    }

    fn finish(mut self) -> Vec<ContentBlock> {
        self.close();
        self.out
            .into_iter()
            .map(|o| match o {
                Out::Paragraph { p, .. } => ContentBlock::Paragraph(p),
                Out::Table(rows) => ContentBlock::Table(rows),
            })
            .collect()
    }

    /// For everything but the body, where there are no tables.
    fn paragraphs(self) -> Vec<ContentParagraph> {
        self.finish()
            .into_iter()
            .filter_map(|b| match b {
                ContentBlock::Paragraph(p) => Some(p),
                ContentBlock::Table(_) => None,
            })
            .collect()
    }
}

/// Elements `name` in `parent`, also inside content controls and the like.
fn wrapped<'a, 'i>(parent: Node<'a, 'i>, name: &str, depth: u32, out: &mut Vec<Node<'a, 'i>>) {
    for n in parent.kids() {
        if n.local() == name {
            out.push(n);
        } else if matches!(n.local(), "sdt" | "sdtContent" | "customXml" | "ins")
            && depth < MAX_DEPTH
        {
            wrapped(n, name, depth + 1, out);
        }
    }
}

/// The newer of several ways a thing is written; the others are for older programs.
fn choice<'a, 'i>(n: Node<'a, 'i>) -> Option<Node<'a, 'i>> {
    n.child("Choice").or_else(|| n.child("Fallback"))
}

/// A link's address if it's one the editor opens: web and mail, never scripts or files.
fn web(url: &str) -> Option<&str> {
    let url = url.trim();
    let is = |scheme: &str| {
        url.get(..scheme.len())
            .is_some_and(|s| s.eq_ignore_ascii_case(scheme))
    };
    (is("http://") || is("https://") || is("mailto:")).then_some(url)
}

/// Text without characters that can't be in a paragraph.
fn clean(s: &str) -> String {
    s.chars()
        .filter_map(|c| match c {
            '\n' | '\r' | '\u{2028}' | '\u{2029}' => Some(' '),
            '\t' => Some('\t'),
            IMAGE_PLACEHOLDER | '\u{FEFF}' => None,
            c if c.is_control() => None,
            c => Some(c),
        })
        .collect()
}

/// The colours Word, Google Docs and LibreOffice give links.
fn usual_link_color(c: &str) -> bool {
    matches!(
        c,
        "#0563c1" | "#1155cc" | "#0000ff" | "#467886" | "#000080" | "#0000ee"
    )
}

/// Too light to read on a white page.
fn near_white(c: &str) -> bool {
    let part = |r: std::ops::Range<usize>| {
        c.get(r)
            .and_then(|s| u8::from_str_radix(s, 16).ok())
            .map_or(0.0, f32::from)
    };
    0.299 * part(1..3) + 0.587 * part(3..5) + 0.114 * part(5..7) > 225.0
}
