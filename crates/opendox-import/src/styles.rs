//! Paragraph and run properties, and the styles they cascade through: document defaults, table
//! style, paragraph style (with what it's based on), character style, then the text's own.

use std::collections::HashMap;

use opendox_model::{Align, Script, StyleName};
use roxmltree::Node;

use crate::xml::{length, number, on, twips, NodeExt};

/// Run properties. `None`: not said here.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct RProps {
    pub bold: Option<bool>,
    pub italic: Option<bool>,
    pub strike: Option<bool>,
    pub underline: Option<bool>,
    pub hidden: Option<bool>,
    /// Caps, outlines and other looks the editor doesn't have.
    pub effects: Option<bool>,
    /// Right-to-left or complex script text: uses `font_cs` and `size_cs`.
    pub complex: Option<bool>,
    pub size: Option<f32>,
    pub size_cs: Option<f32>,
    pub font: Option<String>,
    pub font_ea: Option<String>,
    pub font_cs: Option<String>,
    /// `Some(None)`: automatic.
    pub color: Option<Option<String>>,
    /// The colour is the theme's link colour.
    pub link_color: bool,
    /// `Some(None)`: none.
    pub highlight: Option<Option<String>>,
    pub shade: Option<Option<String>>,
    pub script: Option<Script>,
}

macro_rules! take {
    ($to:ident, $from:ident: $($f:ident),*) => {
        $(if $from.$f.is_some() { $to.$f = $from.$f.clone(); })*
    };
}

impl RProps {
    pub(crate) fn parse(node: Option<Node>, theme: &Theme) -> RProps {
        let Some(n) = node else {
            return RProps::default();
        };
        let fonts = n.child("rFonts");
        let font = |plain: &str, themed: &str| {
            let f = fonts?;
            f.attr(themed)
                .and_then(|t| theme.font(t))
                .or_else(|| f.attr(plain).map(str::to_owned))
                .filter(|s| !s.trim().is_empty())
        };
        let half = |name: &str| {
            let v = n.val(name)?;
            let size = number(v).map(|h| h / 2.0).or_else(|| length(v))?;
            (size > 0.0).then_some(size.min(1638.0))
        };
        let color = n.child("color");
        let effects = [
            "caps",
            "smallCaps",
            "outline",
            "shadow",
            "emboss",
            "imprint",
            "textOutline",
            "textFill",
        ]
        .iter()
        .any(|e| n.flag(e) == Some(true));
        RProps {
            bold: n.flag("b"),
            italic: n.flag("i"),
            strike: match (n.flag("strike"), n.flag("dstrike")) {
                (_, Some(true)) => Some(true),
                (s, d) => s.or(d),
            },
            underline: n.child("u").map(|u| on(u.attr("val"))),
            hidden: n.flag("vanish"),
            effects: effects.then_some(true),
            complex: match (n.flag("rtl"), n.flag("cs")) {
                (Some(true), _) | (_, Some(true)) => Some(true),
                (a, b) => a.or(b),
            },
            size: half("sz"),
            size_cs: half("szCs"),
            font: font("ascii", "asciiTheme").or_else(|| font("hAnsi", "hAnsiTheme")),
            font_ea: font("eastAsia", "eastAsiaTheme"),
            font_cs: font("cs", "cstheme"),
            color: color.and_then(|c| c.attr("val")).map(hex),
            link_color: color
                .and_then(|c| c.attr("themeColor"))
                .is_some_and(|t| t.eq_ignore_ascii_case("hyperlink")),
            highlight: n
                .val("highlight")
                .map(|h| named_color(h).map(str::to_owned)),
            shade: n.child("shd").map(|s| s.attr("fill").and_then(hex)),
            script: n.val("vertAlign").map(|v| match v {
                "superscript" => Script::Super,
                "subscript" => Script::Sub,
                _ => Script::Normal,
            }),
        }
    }

    /// Applies properties that are closer to the text over these.
    pub(crate) fn apply(&mut self, o: &RProps) {
        take!(self, o: bold, italic, strike, underline, hidden, effects, complex, size, size_cs,
            font, font_ea, font_cs, highlight, shade, script);
        if o.color.is_some() {
            self.color = o.color.clone();
            self.link_color = o.link_color;
        }
    }
}

/// `RRGGBB` as `#rrggbb`; anything else (`auto`) is `None`.
pub(crate) fn hex(s: &str) -> Option<String> {
    (s.len() == 6 && s.bytes().all(|b| b.is_ascii_hexdigit()))
        .then(|| format!("#{}", s.to_ascii_lowercase()))
}

/// Word's sixteen highlight colours.
fn named_color(name: &str) -> Option<&'static str> {
    Some(match name {
        "yellow" => "#ffff00",
        "green" => "#00ff00",
        "cyan" => "#00ffff",
        "magenta" => "#ff00ff",
        "blue" => "#0000ff",
        "red" => "#ff0000",
        "darkBlue" => "#000080",
        "darkCyan" => "#008080",
        "darkGreen" => "#008000",
        "darkMagenta" => "#800080",
        "darkRed" => "#800000",
        "darkYellow" => "#808000",
        "darkGray" => "#808080",
        "lightGray" => "#c0c0c0",
        "black" => "#000000",
        "white" => "#ffffff",
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum LineHeight {
    /// A multiple of the natural height.
    Multiple(f32),
    /// Points.
    Exactly(f32),
    AtLeast(f32),
}

/// Paragraph properties. `None`: not said here. Lengths in points.
#[derive(Debug, Clone, Default, PartialEq)]
pub(crate) struct PProps {
    pub align: Option<Align>,
    pub line: Option<LineHeight>,
    pub before: Option<f32>,
    pub after: Option<f32>,
    pub start: Option<f32>,
    pub end: Option<f32>,
    /// Negative hangs.
    pub first: Option<f32>,
    /// Numbering id; `0` takes the paragraph out of its style's list.
    pub num: Option<String>,
    pub level: Option<u8>,
    pub page_break: Option<bool>,
    /// No space to neighbours of the same style.
    pub contextual: Option<bool>,
    /// 0–8 heading levels, 9 body text.
    pub outline: Option<u8>,
    pub tabs: Option<bool>,
    /// Background or borders.
    pub shaded: Option<bool>,
}

impl PProps {
    pub(crate) fn parse(node: Option<Node>) -> PProps {
        let Some(n) = node else {
            return PProps::default();
        };
        let spacing = n.child("spacing");
        // "Auto" spacing is a browser's: one line of 14pt.
        let space = |name: &str, auto: &str| {
            let s = spacing?;
            if s.attr(auto).is_some() && on(s.attr(auto)) {
                return Some(14.0);
            }
            twips(s.attr(name)?).map(|v| v.clamp(0.0, 1584.0))
        };
        let line = spacing.and_then(|s| {
            let v = s.attr("line")?;
            let height = || twips(v).map(f32::abs).filter(|h| *h > 0.0);
            match s.attr("lineRule") {
                Some("exact") => height().map(LineHeight::Exactly),
                Some("atLeast") => height().map(LineHeight::AtLeast),
                _ => number(v)
                    .filter(|l| *l > 0.0)
                    .map(|l| LineHeight::Multiple(l / 240.0)),
            }
        });
        let ind = n.child("ind");
        let indent = |names: [&str; 2]| {
            let i = ind?;
            twips(i.attr(names[0]).or_else(|| i.attr(names[1]))?)
        };
        let first = ind.and_then(|i| {
            i.attr("hanging")
                .and_then(twips)
                .map(|v| -v)
                .or_else(|| i.attr("firstLine").and_then(twips))
        });
        let num = n.child("numPr");
        let shaded = n
            .child("shd")
            .and_then(|s| hex(s.attr("fill")?))
            .is_some_and(|c| c != "#ffffff")
            || n.child("pBdr").is_some_and(draws);
        PProps {
            align: n.val("jc").map(|v| match v {
                "center" => Align::Center,
                "right" | "end" => Align::Right,
                "both" | "distribute" | "thaiDistribute" | "lowKashida" | "mediumKashida"
                | "highKashida" => Align::Justify,
                _ => Align::Left,
            }),
            line,
            before: space("before", "beforeAutospacing"),
            after: space("after", "afterAutospacing"),
            start: indent(["start", "left"]),
            end: indent(["end", "right"]),
            first,
            num: num.and_then(|n| n.val("numId")).map(str::to_owned),
            level: num
                .and_then(|n| n.val("ilvl"))
                .and_then(|v| v.trim().parse().ok()),
            page_break: n.flag("pageBreakBefore"),
            contextual: n.flag("contextualSpacing"),
            outline: n.val("outlineLvl").and_then(|v| v.trim().parse().ok()),
            tabs: n
                .child("tabs")
                .map(|t| t.kids().any(|t| t.attr("val") != Some("clear"))),
            shaded: shaded.then_some(true),
        }
    }

    pub(crate) fn apply(&mut self, o: &PProps) {
        take!(self, o: align, line, before, after, start, end, first, num, level, page_break,
            contextual, outline, tabs, shaded);
    }

    /// Only the indents: what a numbering level brings.
    pub(crate) fn apply_indents(&mut self, o: &PProps) {
        take!(self, o: start, end, first);
    }
}

/// The theme's heading and body fonts, which styles refer to by role.
#[derive(Debug, Default)]
pub(crate) struct Theme {
    major: [Option<String>; 3],
    minor: [Option<String>; 3],
}

impl Theme {
    pub(crate) fn parse(root: Option<Node>) -> Theme {
        let fonts = |name: &'static str| {
            let set = root.and_then(|r| r.all(name).next());
            ["latin", "ea", "cs"].map(|slot| {
                set.and_then(|s| s.child(slot))
                    .and_then(|f| f.attr("typeface"))
                    .filter(|t| !t.is_empty())
                    .map(str::to_owned)
            })
        };
        Theme {
            major: fonts("majorFont"),
            minor: fonts("minorFont"),
        }
    }

    /// `minorHAnsi`, `majorEastAsia`, `minorBidi`, …
    fn font(&self, role: &str) -> Option<String> {
        let set = if role.starts_with("major") {
            &self.major
        } else {
            &self.minor
        };
        let slot = if role.ends_with("EastAsia") {
            1
        } else if role.ends_with("Bidi") {
            2
        } else {
            0
        };
        set[slot].clone()
    }
}

/// A style with everything it's based on applied.
#[derive(Debug, Clone, Default)]
pub(crate) struct Style {
    pub p: PProps,
    pub r: RProps,
    /// The editor's style it stands for.
    pub name: StyleName,
    /// A table style that draws lines.
    pub borders: bool,
}

struct Raw {
    name: String,
    based_on: Option<String>,
    style: Style,
}

#[derive(Default)]
pub(crate) struct Styles {
    styles: HashMap<String, Style>,
    default_paragraph: Option<String>,
    default_table: Option<String>,
    pub defaults_p: PProps,
    pub defaults_r: RProps,
}

/// How many styles one may be based on. Word stops at 11.
const MAX_CHAIN: usize = 20;

impl Styles {
    pub(crate) fn parse(root: Option<Node>, theme: &Theme) -> Styles {
        let Some(root) = root else {
            return Styles::default();
        };
        let defaults = root.child("docDefaults");
        let default = |outer: &str, inner: &str| defaults?.child(outer)?.child(inner);
        let mut out = Styles {
            defaults_p: PProps::parse(default("pPrDefault", "pPr")),
            defaults_r: RProps::parse(default("rPrDefault", "rPr"), theme),
            ..Default::default()
        };
        let mut raw: HashMap<&str, Raw> = HashMap::new();
        for s in root.kids().filter(|n| n.local() == "style") {
            let Some(id) = s.attr("styleId") else {
                continue;
            };
            if s.attr("default").is_some() && on(s.attr("default")) {
                match s.attr("type") {
                    Some("paragraph") => out.default_paragraph = Some(id.to_owned()),
                    Some("table") => out.default_table = Some(id.to_owned()),
                    _ => {}
                }
            }
            raw.insert(
                id,
                Raw {
                    name: s.val("name").unwrap_or(id).trim().to_lowercase(),
                    based_on: s.val("basedOn").map(str::to_owned),
                    style: Style {
                        p: PProps::parse(s.child("pPr")),
                        r: RProps::parse(s.child("rPr"), theme),
                        name: StyleName::Normal,
                        borders: s
                            .child("tblPr")
                            .and_then(|t| t.child("tblBorders"))
                            .is_some_and(draws),
                    },
                },
            );
        }
        for id in raw.keys() {
            let mut chain = vec![&raw[id]];
            while let Some(base) = chain
                .last()
                .and_then(|s| s.based_on.as_deref())
                .and_then(|b| raw.get(b))
            {
                if chain.len() == MAX_CHAIN {
                    break;
                }
                chain.push(base);
            }
            let mut style = Style::default();
            for s in chain.iter().rev() {
                style.p.apply(&s.style.p);
                style.r.apply(&s.style.r);
                style.borders |= s.style.borders;
            }
            style.name = named(&raw[id].name)
                .or_else(|| match style.p.outline {
                    Some(level) => heading(level),
                    None => chain.iter().find_map(|s| named(&s.name)),
                })
                .unwrap_or_default();
            out.styles.insert((*id).to_owned(), style);
        }
        out
    }

    pub(crate) fn get(&self, id: &str) -> Option<&Style> {
        self.styles.get(id)
    }

    /// The id of the paragraph style in effect.
    pub(crate) fn paragraph_id<'a>(&'a self, id: Option<&'a str>) -> Option<&'a str> {
        id.filter(|id| self.styles.contains_key(*id))
            .or(self.default_paragraph.as_deref())
    }

    pub(crate) fn table(&self, id: Option<&str>) -> Option<&Style> {
        id.or(self.default_table.as_deref())
            .and_then(|id| self.get(id))
    }

    /// A run's properties in full, from every layer it's under.
    pub(crate) fn run(
        &self,
        table: Option<&RProps>,
        paragraph: &RProps,
        character: Option<&RProps>,
        direct: &RProps,
    ) -> RProps {
        let mut out = self.defaults_r.clone();
        for layer in [table, Some(paragraph), character, Some(direct)]
            .into_iter()
            .flatten()
        {
            out.apply(layer);
        }
        // Bold and the like toggle: a bold character style in a bold paragraph isn't bold.
        let toggle = |get: fn(&RProps) -> Option<bool>| {
            get(direct).or_else(|| {
                let layers = [table, Some(paragraph), character];
                let set: Vec<bool> = layers.into_iter().flatten().filter_map(get).collect();
                let default = get(&self.defaults_r);
                if set.is_empty() {
                    return default;
                }
                let odd = set.iter().filter(|on| **on).count() % 2 == 1;
                Some(odd || default.unwrap_or(false))
            })
        };
        out.bold = toggle(|r| r.bold);
        out.italic = toggle(|r| r.italic);
        out.strike = toggle(|r| r.strike);
        out.hidden = toggle(|r| r.hidden);
        out
    }
}

/// Whether a set of borders draws anything.
pub(crate) fn draws(borders: Node) -> bool {
    borders
        .kids()
        .any(|b| !matches!(b.attr("val"), None | Some("none" | "nil")))
}

/// The editor's style for one of Word's built-in names. Word shows these translated but
/// always stores them in English.
fn named(name: &str) -> Option<StyleName> {
    match name {
        "normal" => Some(StyleName::Normal),
        "title" => Some(StyleName::Title),
        "subtitle" => Some(StyleName::Subtitle),
        _ => heading(
            name.strip_prefix("heading ")?
                .parse::<u8>()
                .ok()?
                .checked_sub(1)?,
        ),
    }
}

/// The heading for an outline level (from 0); levels past the editor's six are its smallest.
pub(crate) fn heading(level: u8) -> Option<StyleName> {
    (level < 9).then(|| StyleName::Heading((level + 1).min(6)))
}
