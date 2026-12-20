//! The document as structure rather than geometry, for what can't read a canvas: the editor
//! builds a hidden HTML copy from it for screen readers, and speaks parts of it as the caret
//! moves.

use std::fmt::Write;
use std::ops::Range;

use opendox_model::{list_markers, Block, Document, FieldKind, Outline, SlotFormat, TextRef};
use serde_json::{json, Map, Value};

use crate::{list_code, style_code};

/// Reads structure out of a laid-out document.
pub(crate) struct Structure<'a> {
    pub(crate) doc: &'a Document,
    pub(crate) outline: &'a Outline,
    pub(crate) formats: &'a [SlotFormat],
}

impl Structure<'_> {
    /// One line per block, in reading order (header, body, footnotes, footer): the flat
    /// positions of its paragraphs separated by commas, a tab, and the block as JSON. The JSON
    /// has no positions, so a block that only moved keeps the same JSON.
    ///
    /// Blocks: `{"s": style, "r": parts}` for a paragraph (style codes as in
    /// [`crate::Editor::set_paragraph_style`]); `{"list": [{"k": kind, "l": level, "c":
    /// checked, "m": marker, "r": parts}]}` for neighbouring items of one list; `{"rows":
    /// [[cell blocks]]}` for a table; `{"region": "header" | "footer" | "footnote", "n":
    /// number, "blocks": [...]}`. Parts are described at [`Structure::parts`].
    pub(crate) fn lines(&self) -> String {
        let markers = list_markers(self.formats);
        let mut out = String::new();
        let mut emit = |slots: &[usize], block: &Value| {
            if !out.is_empty() {
                out.push('\n');
            }
            for (k, i) in slots.iter().enumerate() {
                let comma = if k > 0 { "," } else { "" };
                let _ = write!(out, "{comma}{}", self.outline.slots[*i].flat);
            }
            let _ = write!(out, "\t{block}");
        };
        let region = |name: &str, slots: Range<usize>, n: usize| {
            let blocks = self.paragraphs(&slots.collect::<Vec<_>>(), &markers);
            json!({"region": name, "n": n, "blocks": blocks.into_iter().map(|b| b.1).collect::<Vec<_>>()})
        };
        let o = self.outline;
        if !o.header.is_empty() {
            let slots: Vec<usize> = o.header.clone().collect();
            emit(&slots, &region("header", o.header.clone(), 0));
        }
        let mut run: Vec<usize> = Vec::new();
        for b in &o.blocks {
            match b {
                Block::Paragraph(i) => run.push(*i),
                Block::Table(t) => {
                    for (slots, block) in self.paragraphs(&std::mem::take(&mut run), &markers) {
                        emit(&slots, &block);
                    }
                    let mut slots = Vec::new();
                    let rows: Vec<Vec<Vec<Value>>> = t
                        .cells
                        .iter()
                        .map(|row| {
                            row.iter()
                                .map(|cell| {
                                    let cell: Vec<usize> = cell.clone().collect();
                                    slots.extend_from_slice(&cell);
                                    let blocks = self.paragraphs(&cell, &markers);
                                    blocks.into_iter().map(|b| b.1).collect()
                                })
                                .collect()
                        })
                        .collect();
                    emit(&slots, &json!({ "rows": rows }));
                }
            }
        }
        for (slots, block) in self.paragraphs(&run, &markers) {
            emit(&slots, &block);
        }
        for (k, n) in o.footnotes.iter().enumerate() {
            let slots: Vec<usize> = n.slots.clone().collect();
            emit(&slots, &region("footnote", n.slots.clone(), k + 1));
        }
        if !o.footer.is_empty() {
            let slots: Vec<usize> = o.footer.clone().collect();
            emit(&slots, &region("footer", o.footer.clone(), 0));
        }
        out
    }

    /// Paragraph blocks for these slots, neighbouring items of one list joined into one block.
    fn paragraphs(&self, slots: &[usize], markers: &[Option<String>]) -> Vec<(Vec<usize>, Value)> {
        let mut out: Vec<(Vec<usize>, Value)> = Vec::new();
        let mut open_list: Option<u64> = None;
        for &i in slots {
            let Some(f) = self.formats.get(i) else {
                continue;
            };
            let parts = self.slot_parts(i, 0, usize::MAX);
            let Some(l) = f.paragraph.list else {
                open_list = None;
                let style = style_code(f.paragraph.style);
                out.push((vec![i], json!({"s": style, "r": parts})));
                continue;
            };
            let mut item = Map::new();
            item.insert("k".into(), list_code(Some(l.kind)).into());
            item.insert("l".into(), l.level.into());
            item.insert("c".into(), l.checked.into());
            if let Some(Some(m)) = markers.get(i) {
                item.insert("m".into(), m.as_str().into());
            }
            item.insert("r".into(), parts.into());
            let same = open_list == Some(l.id);
            open_list = Some(l.id);
            match out.last_mut() {
                Some((at, Value::Object(block))) if same => {
                    if let Some(Value::Array(items)) = block.get_mut("list") {
                        items.push(item.into());
                        at.push(i);
                    }
                }
                _ => out.push((vec![i], json!({ "list": [item] }))),
            }
        }
        out
    }

    /// The text between two flat positions as JSON parts, `"\n"` between paragraphs: strings
    /// for plain text, `{"t": text, "u": url}` for a link, `{"alt": text}` for an image,
    /// `{"note": number}` for a footnote reference, `{"field": "page" | "pages"}` for a page
    /// number or count, `{"var": name}` for a variable.
    pub(crate) fn parts(&self, a: usize, b: usize) -> Vec<Value> {
        let (lo, hi) = (a.min(b), a.max(b));
        let mut out = Vec::new();
        let mut first = true;
        for (i, s) in self.outline.slots.iter().enumerate() {
            if s.flat_end() < lo || s.flat > hi {
                continue;
            }
            if !first {
                out.push("\n".into());
            }
            first = false;
            out.extend(self.slot_parts(i, lo.saturating_sub(s.flat), hi - s.flat));
        }
        out
    }

    /// Chars `from..to` of one paragraph, as [`Structure::parts`].
    fn slot_parts(&self, i: usize, from: usize, to: usize) -> Vec<Value> {
        let slot = &self.outline.slots[i];
        let Some(f) = self.formats.get(i) else {
            return Vec::new();
        };
        let in_text = matches!(slot.container, TextRef::Body | TextRef::Cell(_));
        let mut out: Vec<Value> = Vec::new();
        let mut text = String::new();
        let mut url: Option<&str> = None;
        let flush = |text: &mut String, url: Option<&str>, out: &mut Vec<Value>| {
            if text.is_empty() {
                return;
            }
            let t = std::mem::take(text);
            out.push(match url {
                Some(u) => json!({"t": t, "u": u}),
                None => t.into(),
            });
        };
        let mut runs = f.runs.iter().peekable();
        for (k, c) in slot.text.chars().enumerate().take(to).skip(from) {
            while runs.next_if(|r| r.range.end <= k).is_some() {}
            let link = runs
                .peek()
                .filter(|r| r.range.contains(&k))
                .and_then(|r| r.format.link.as_deref());
            if link != url {
                flush(&mut text, url, &mut out);
                url = link;
            }
            let object = if c != opendox_model::IMAGE_PLACEHOLDER {
                None
            } else if let Some(r) = f.images.iter().find(|r| r.offset == k) {
                let alt = self.doc.image_props(&r.id).map_or(String::new(), |p| p.alt);
                Some(json!({ "alt": alt }))
            } else if let Some(v) = f.variables.iter().find(|v| v.offset == k) {
                Some(json!({ "var": v.name }))
            } else if let Some(r) = f.fields.iter().find(|r| r.offset == k) {
                Some(json!({"field": match r.kind {
                    FieldKind::PageNumber => "page",
                    FieldKind::PageCount => "pages",
                }}))
            } else {
                let notes = &self.outline.footnotes;
                let at = slot.flat + k;
                let n = notes.iter().position(|n| in_text && n.reference == at);
                n.map(|n| json!({"note": n + 1}))
            };
            match object {
                Some(o) => {
                    flush(&mut text, url, &mut out);
                    out.push(o);
                }
                None => text.push(c),
            }
        }
        flush(&mut text, url, &mut out);
        out
    }
}
