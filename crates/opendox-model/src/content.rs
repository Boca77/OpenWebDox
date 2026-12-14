//! A whole document as plain data, and replacing a document's content with it.
//!
//! Importers (.docx) build a [`Content`] without knowing about the CRDT;
//! [`Document::replace_content`] writes it as one change, so it is one undo step and syncs to
//! other replicas like any edit.

use std::collections::HashMap;

use loro::{LoroList, LoroMap, LoroText};

use crate::comments::push_reply;
use crate::document::Document;
use crate::error::ModelError;
use crate::footnote::{FOOTNOTES, FOOTNOTE_MARK};
use crate::format::{mark_new_paragraph, mark_new_text, CharFormat, FormatRun, ParagraphFormat};
use crate::header::{FieldKind, FIELD_MARK, FOOTER, HEADER};
use crate::image::{ImageData, ImageProps, IMAGE_MARK, IMAGE_PLACEHOLDER};
use crate::outline::{Outline, TextRef};
use crate::page::PageSetup;
use crate::table::{CellRef, TableHandle, TABLE_MARK, TABLE_PLACEHOLDER};

/// A document's content.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Content {
    pub blocks: Vec<ContentBlock>,
    /// `None`: no header.
    pub header: Option<Vec<ContentParagraph>>,
    pub footer: Option<Vec<ContentParagraph>>,
    /// `None` keeps the document's page setup; an unusable one is ignored.
    pub page: Option<PageSetup>,
    /// Referred to by index from [`ContentParagraph::comments`].
    pub comments: Vec<ContentComment>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ContentBlock {
    Paragraph(ContentParagraph),
    /// Rows of cells of paragraphs. Short rows are filled up with empty cells.
    Table(Vec<Vec<Vec<ContentParagraph>>>),
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ContentParagraph {
    /// Without line breaks. Every [`ContentParagraph::objects`] entry has an
    /// [`IMAGE_PLACEHOLDER`] here; other placeholders are dropped.
    pub text: String,
    /// Char ranges of `text`, in order, not overlapping. Default stretches may be left out.
    pub runs: Vec<FormatRun>,
    /// List ids only need to be consistent within the content; the document gets new ones.
    pub format: ParagraphFormat,
    /// What the placeholders in `text` stand for, by char offset, in order.
    pub objects: Vec<(usize, ContentObject)>,
    /// Ends of comment ranges in this paragraph.
    pub comments: Vec<CommentEnd>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ContentObject {
    Image(Box<ImageData>, ImageProps),
    /// Only meaningful in the header and footer.
    Field(FieldKind),
    /// A footnote reference with the note's paragraphs. Only in body and cell text.
    Footnote(Vec<ContentParagraph>),
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct ContentComment {
    pub author: String,
    pub text: String,
    /// Milliseconds since the Unix epoch.
    pub created: f64,
    pub resolved: bool,
    /// `(author, text, created)`.
    pub replies: Vec<(String, String, f64)>,
}

/// Where a comment's range starts or ends: a char offset in a paragraph.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CommentEnd {
    /// Index into [`Content::comments`].
    pub comment: usize,
    pub offset: usize,
    pub start: bool,
}

/// Comment range ends as flat char positions are only known once everything is written, so
/// they're collected per container: `(container, char offset)`.
type End = Option<(TextRef, usize)>;

#[derive(Default)]
struct Writer {
    lists: HashMap<u64, u64>,
    ends: HashMap<usize, (End, End)>,
}

impl Document {
    /// Replaces everything in the document (text, tables, images, notes, header, footer and
    /// comments; page setup if given) with `content`, as one change.
    pub fn replace_content(&self, content: &Content) -> Result<(), ModelError> {
        let mut w = Writer::default();
        self.clear_content()?;

        // The body's whole text at once, then its marks: far fewer operations than inserting
        // paragraph by paragraph. A table is its placeholder on a line of its own, and the
        // text can't end with one.
        let mut text = String::new();
        let mut at = 0;
        let mut paragraphs: Vec<(usize, &ContentParagraph, String)> = Vec::new();
        let mut tables: Vec<(usize, &Vec<Vec<Vec<ContentParagraph>>>)> = Vec::new();
        for (i, block) in content.blocks.iter().enumerate() {
            if i > 0 {
                text.push('\n');
                at += 1;
            }
            match block {
                ContentBlock::Paragraph(p) => {
                    let t = clean(p);
                    text.push_str(&t);
                    let n = t.chars().count();
                    paragraphs.push((at, p, t));
                    at += n;
                }
                ContentBlock::Table(rows) => {
                    text.push(TABLE_PLACEHOLDER);
                    tables.push((at, rows));
                    at += 1;
                }
            }
        }
        if matches!(content.blocks.last(), Some(ContentBlock::Table(_))) {
            text.push('\n');
        }
        let body = self.body();
        body.insert(0, &text).map_err(crdt)?;
        // Tables first: a placeholder ends a paragraph only once it's marked as a table.
        for (at, rows) in tables {
            self.write_table(&body, at, rows, &mut w)?;
        }
        for (at, p, t) in paragraphs {
            self.write_paragraph(&TextRef::Body, &body, at, p, &t, &mut w)?;
        }

        let page = self.doc.get_map("page");
        for (key, container, paras) in [
            (HEADER, TextRef::Header, &content.header),
            (FOOTER, TextRef::Footer, &content.footer),
        ] {
            let Some(paras) = paras else { continue };
            page.insert(key, true).map_err(crdt)?;
            let text = self.container(&container)?;
            self.write_paragraphs(&container, &text, paras, &mut w)?;
        }
        if let Some(setup) = content.page.filter(PageSetup::is_valid) {
            self.raw_set_page_setup(setup)?;
        }
        self.write_comments(&content.comments, w.ends)?;
        self.doc.commit();
        Ok(())
    }

    /// Empties every container, without committing. Records nothing refers to any more
    /// (tables, images, notes) stay, as after any delete, so undo finds them.
    fn clear_content(&self) -> Result<(), ModelError> {
        let none = ParagraphFormat::default();
        for (container, flag) in [
            (TextRef::Body, None),
            (TextRef::Header, Some(HEADER)),
            (TextRef::Footer, Some(FOOTER)),
        ] {
            let text = self.container(&container)?;
            let n = text.len_unicode();
            if n > 0 {
                text.delete(0, n).map_err(crdt)?;
            }
            // The last paragraph's format is kept beside the text.
            if self.paragraph_format_in(&container, 0) != none {
                self.write_paragraph_format(&container, 0, none)?;
            }
            let page = self.doc.get_map("page");
            if let Some(flag) = flag.filter(|f| page.get(f).is_some()) {
                page.delete(flag).map_err(crdt)?;
            }
        }
        let comments = self.comments_map();
        let ids: Vec<String> = comments.keys().map(|k| k.to_string()).collect();
        for id in ids {
            comments.delete(&id).map_err(crdt)?;
        }
        Ok(())
    }

    /// Writes paragraphs into an empty container.
    fn write_paragraphs(
        &self,
        container: &TextRef,
        text: &LoroText,
        paras: &[ContentParagraph],
        w: &mut Writer,
    ) -> Result<(), ModelError> {
        let texts: Vec<String> = paras.iter().map(clean).collect();
        text.insert(0, &texts.join("\n")).map_err(crdt)?;
        let mut at = 0;
        for (p, t) in paras.iter().zip(&texts) {
            self.write_paragraph(container, text, at, p, t, w)?;
            at += t.chars().count() + 1;
        }
        Ok(())
    }

    /// Formats a paragraph whose text `t` is already at `at`, and fills in its objects.
    fn write_paragraph(
        &self,
        container: &TextRef,
        text: &LoroText,
        at: usize,
        p: &ContentParagraph,
        t: &str,
        w: &mut Writer,
    ) -> Result<(), ModelError> {
        let n = t.chars().count();
        for r in &p.runs {
            let (a, b) = (r.range.start.min(n), r.range.end.min(n));
            if a < b && r.format != CharFormat::default() {
                mark_new_text(text, at + a..at + b, &r.format)?;
            }
        }
        for (offset, object) in &p.objects {
            let i = at + offset;
            if t.chars().nth(*offset) != Some(IMAGE_PLACEHOLDER) {
                continue;
            }
            match object {
                ContentObject::Image(data, props) => {
                    let id = self.raw_new_image(data, props)?;
                    text.mark(i..i + 1, IMAGE_MARK, id.as_str()).map_err(crdt)?;
                }
                ContentObject::Field(kind) => {
                    text.mark(i..i + 1, FIELD_MARK, kind.key()).map_err(crdt)?;
                }
                ContentObject::Footnote(paras) => {
                    let id = self.new_id("n");
                    text.mark(i..i + 1, FOOTNOTE_MARK, id.as_str())
                        .map_err(crdt)?;
                    let note = self
                        .doc
                        .get_map(FOOTNOTES)
                        .insert_container(&id, LoroText::new())
                        .map_err(crdt)?;
                    self.write_paragraphs(&TextRef::Footnote(id), &note, paras, w)?;
                }
            }
        }
        for e in &p.comments {
            let ends = w.ends.entry(e.comment).or_default();
            let here = Some((container.clone(), at + e.offset.min(n)));
            if e.start {
                ends.0 = here;
            } else {
                ends.1 = here;
            }
        }
        let mut f = p.format;
        if let Some(l) = &mut f.list {
            l.id = *w.lists.entry(l.id).or_insert_with(|| self.new_list_id());
        }
        if f == ParagraphFormat::default() {
            return Ok(());
        }
        if at + n < text.len_unicode() {
            // Fresh text: the character after the paragraph is the line break ending it.
            mark_new_paragraph(text, at + n, f)
        } else {
            self.write_paragraph_format(container, at, f)
        }
    }

    fn write_table(
        &self,
        body: &LoroText,
        at: usize,
        rows: &[Vec<Vec<ContentParagraph>>],
        w: &mut Writer,
    ) -> Result<(), ModelError> {
        let cols = rows.iter().map(Vec::len).max().unwrap_or(0).max(1);
        let id = self.new_id("t");
        body.mark(at..at + 1, TABLE_MARK, id.as_str())
            .map_err(crdt)?;
        let map = self
            .tables_map()
            .insert_container(&id, LoroMap::new())
            .map_err(crdt)?;
        let columns: Vec<String> = (0..cols).map(|_| self.new_id("c")).collect();
        let table = TableHandle { map };
        table.init(&columns, rows.len().max(1)).map_err(crdt)?;
        for (row, cells) in rows.iter().enumerate() {
            for (col, paras) in cells.iter().enumerate() {
                let container = TextRef::Cell(CellRef {
                    table: id.clone(),
                    row,
                    col,
                });
                let text = self.container(&container)?;
                self.write_paragraphs(&container, &text, paras, w)?;
            }
        }
        Ok(())
    }

    /// Comments whose range survived with some text in it.
    fn write_comments(
        &self,
        comments: &[ContentComment],
        ends: HashMap<usize, (End, End)>,
    ) -> Result<(), ModelError> {
        if comments.is_empty() {
            return Ok(());
        }
        let outline = self.outline();
        for (i, c) in comments.iter().enumerate() {
            let Some((Some((start, a)), Some((end, b)))) = ends.get(&i) else {
                continue;
            };
            let (Some(a), Some(b)) = (flat(&outline, start, *a), flat(&outline, end, *b)) else {
                continue;
            };
            if a >= b {
                continue;
            }
            let id = self.new_id("c");
            let record =
                self.raw_add_comment(&id, &outline, a..b, &c.author, &c.text, c.created)?;
            if c.resolved {
                record.insert("resolved", true).map_err(crdt)?;
            }
            let replies = record
                .insert_container("replies", LoroList::new())
                .map_err(crdt)?;
            for (author, text, created) in &c.replies {
                push_reply(&replies, author, text, *created)?;
            }
        }
        Ok(())
    }
}

/// Flat position of char `offset` of a container, on a grapheme boundary.
fn flat(outline: &Outline, container: &TextRef, offset: usize) -> Option<usize> {
    let slot = outline
        .slots
        .iter()
        .rev()
        .find(|s| s.container == *container && s.offset <= offset)?;
    let pos = slot.flat + (offset - slot.offset).min(slot.text.chars().count());
    Some(outline.snap(pos))
}

/// A paragraph's text without line breaks, and with placeholders only where objects are.
fn clean(p: &ContentParagraph) -> String {
    p.text
        .chars()
        .enumerate()
        .map(|(i, c)| match c {
            '\n' => ' ',
            // Kept in place (offsets count chars) but as something that draws nothing.
            IMAGE_PLACEHOLDER if !p.objects.iter().any(|(o, _)| *o == i) => '\u{200B}',
            c => c,
        })
        .collect()
}

fn crdt(e: impl std::fmt::Display) -> ModelError {
    ModelError::Crdt(e.to_string())
}
