//! Word's lists. A paragraph names a numbering (`numId`) and a level; the numbering points at
//! an abstract one, where each level says what its marker looks like. The editor has three
//! kinds of list with fixed markers, so this only has to tell which kind a level is.

use std::cell::RefCell;
use std::collections::HashMap;

use opendox_model::{ListKind, MAX_LIST_LEVEL};
use roxmltree::Node;

use crate::styles::{PProps, Styles};
use crate::symbols::symbol;
use crate::xml::NodeExt;

#[derive(Debug, Clone)]
pub(crate) struct Level {
    /// `None`: the level shows no marker.
    pub kind: Option<ListKind>,
    /// A ticked checklist item.
    pub checked: bool,
    /// The marker is what the editor draws at this level.
    same: bool,
    pub p: PProps,
    /// Paragraphs in this style are at this level.
    style: Option<String>,
}

struct Abstract {
    levels: HashMap<u8, Level>,
    /// Defined by a numbering style instead of here.
    link: Option<String>,
}

struct Num {
    of: String,
    levels: HashMap<u8, Level>,
    /// Restarts its numbers, so it's a list apart from others of the same abstract one.
    restarts: bool,
    starts_elsewhere: bool,
}

#[derive(Default)]
pub(crate) struct Numbering {
    abstracts: HashMap<String, Abstract>,
    nums: HashMap<String, Num>,
    /// Small numbers for lists, in order of first use.
    ids: RefCell<HashMap<String, u64>>,
}

/// What a list paragraph is.
pub(crate) struct Item<'a> {
    pub level: &'a Level,
    pub depth: u8,
    /// Equal for items of one list, from 1.
    pub list: u64,
    /// Its marker is what the editor will draw.
    pub same: bool,
}

impl Numbering {
    pub(crate) fn parse(root: Option<Node>) -> Numbering {
        let mut out = Numbering::default();
        let Some(root) = root else {
            return out;
        };
        for n in root.kids() {
            match n.local() {
                "abstractNum" => {
                    if let Some(id) = n.attr("abstractNumId") {
                        let a = Abstract {
                            levels: levels(n),
                            link: n.val("numStyleLink").map(str::to_owned),
                        };
                        out.abstracts.insert(id.to_owned(), a);
                    }
                }
                "num" => {
                    let (Some(id), Some(of)) = (n.attr("numId"), n.val("abstractNumId")) else {
                        continue;
                    };
                    let mut num = Num {
                        of: of.to_owned(),
                        levels: HashMap::new(),
                        restarts: false,
                        starts_elsewhere: false,
                    };
                    for o in n.kids().filter(|k| k.local() == "lvlOverride") {
                        num.levels.extend(levels(o));
                        if let Some(start) = o.val("startOverride") {
                            num.restarts = true;
                            num.starts_elsewhere |= start != "1";
                        }
                    }
                    num.restarts |= !num.levels.is_empty();
                    out.nums.insert(id.to_owned(), num);
                }
                _ => {}
            }
        }
        out
    }

    /// The item a paragraph with these properties is, if any.
    pub(crate) fn item(
        &self,
        p: &PProps,
        style_id: Option<&str>,
        styles: &Styles,
    ) -> Option<Item<'_>> {
        let id = p.num.as_deref()?;
        let num = self.nums.get(id)?;
        let mut of = self.abstracts.get(&num.of)?;
        if let Some(link) = &of.link {
            let linked = styles.get(link)?.p.num.as_deref()?;
            of = self.abstracts.get(&self.nums.get(linked)?.of)?;
        }
        let depth = p
            .level
            .or_else(|| {
                // Numbering from a style: the level that names the style.
                of.levels
                    .iter()
                    .find(|(_, l)| l.style.is_some() && l.style.as_deref() == style_id)
                    .map(|(n, _)| *n)
            })
            .unwrap_or(0)
            .min(MAX_LIST_LEVEL);
        let level = num.levels.get(&depth).or_else(|| of.levels.get(&depth))?;
        let key = if num.restarts {
            format!("n{id}")
        } else {
            format!("a{}", num.of)
        };
        let mut ids = self.ids.borrow_mut();
        let next = ids.len() as u64 + 1;
        Some(Item {
            level,
            depth,
            list: *ids.entry(key).or_insert(next),
            same: level.same && !num.starts_elsewhere,
        })
    }
}

fn levels(n: Node) -> HashMap<u8, Level> {
    n.kids()
        .filter(|k| k.local() == "lvl")
        .filter_map(|l| {
            let depth: u8 = l.attr("ilvl")?.trim().parse().ok()?;
            (depth <= MAX_LIST_LEVEL).then(|| (depth, level(l, depth)))
        })
        .collect()
}

fn level(l: Node, depth: u8) -> Level {
    let format = l.val("numFmt").unwrap_or("decimal");
    let text = l.val("lvlText").unwrap_or_default();
    let font = l
        .child("rPr")
        .and_then(|r| r.child("rFonts"))
        .and_then(|f| f.attr("ascii"))
        .unwrap_or_default();
    let (kind, checked, same) = match format {
        "none" => (None, false, true),
        "bullet" => {
            let mark = text.chars().next().and_then(|c| symbol(font, u32::from(c)));
            match mark {
                Some('☐' | '□' | '❑' | '❏') => (Some(ListKind::Check), false, true),
                Some('☑' | '☒') => (Some(ListKind::Check), true, true),
                // Which round or square bullet it was isn't worth a warning.
                _ => (Some(ListKind::Bullet), false, true),
            }
        }
        _ => {
            let ours = ["decimal", "lowerLetter", "lowerRoman"][usize::from(depth % 3)];
            let same = format == ours
                && text == format!("%{}.", depth + 1)
                && l.val("start").is_none_or(|s| s == "1");
            (Some(ListKind::Number), false, same)
        }
    };
    Level {
        kind,
        checked,
        same,
        p: PProps::parse(l.child("pPr")),
        style: l.val("pStyle").map(str::to_owned),
    }
}
