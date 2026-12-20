//! Variables: named placeholders in the text ("Client's name"), swapped for real values when
//! the document is used.
//!
//! A variable is the object placeholder character marked `variable = <name>` (mark expand
//! `None`, so typing beside it never joins it), in any text: body, cells, header, footer and
//! footnotes. It's one character, so the caret steps over it and Backspace removes it whole;
//! it carries the character format of the text it sits in, which a filled-in value takes.
//!
//! Names are compared by [`variable_key`] (case and spacing ignored), so "Client name" and
//! "client  Name" are one variable. A name is stored as written.
//!
//! [`Document::fill_variables`] turns every variable into ordinary text: its value, or
//! [`BLANK`] when it has none. It's meant for a throwaway copy of the document (a preview, an
//! export); the filled text can carry a `filled = <name>` mark that only the screen uses.

use std::collections::HashMap;
use std::ops::Range;

use loro::LoroText;

use crate::document::Document;
use crate::error::ModelError;
use crate::format::{attrs_of, CharFormat};
use crate::image::IMAGE_PLACEHOLDER;
use crate::outline::{Outline, TextRef};

pub(crate) const VARIABLE_MARK: &str = "variable";
/// On text a variable was filled in with: the variable's name. Screen only (a preview's tint,
/// a click on a value going to its field); exports ignore it.
pub(crate) const FILLED_MARK: &str = "filled";

/// What a variable without a value becomes when filled in: a line to write on.
pub const BLANK: &str = "________";

/// A variable in the document.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VariableRef {
    /// Flat position of its placeholder.
    pub pos: usize,
    pub name: String,
}

/// A variable in a paragraph: its char offset from the paragraph's start, and its name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VariableSpot {
    pub offset: usize,
    pub name: String,
}

/// Text in a paragraph that a variable was filled in with ([`Document::fill_variables`] with
/// `mark`): its char range from the paragraph's start, and the variable's name.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FilledRun {
    pub range: Range<usize>,
    pub name: String,
}

/// What a variable's name is compared by: lower case, spaces trimmed and runs of spaces
/// made one.
pub fn variable_key(name: &str) -> String {
    name.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

/// A name as stored: trimmed, inner runs of spaces made one, no control or placeholder
/// characters. `None` if nothing is left.
pub(crate) fn clean_name(name: &str) -> Option<String> {
    let kept: String = name
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|&c| !c.is_control() && c != IMAGE_PLACEHOLDER)
        .collect();
    let joined = kept.split_whitespace().collect::<Vec<_>>().join(" ");
    (!joined.is_empty()).then_some(joined)
}

/// A value as written into the text: on one line (line breaks and tabs become spaces), no
/// control or placeholder characters. `None` if it's empty or only spaces.
fn clean_value(value: &str) -> Option<String> {
    let kept: String = value
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|&c| !c.is_control() && c != IMAGE_PLACEHOLDER)
        .collect();
    (!kept.trim().is_empty()).then_some(kept)
}

/// A variable's placeholder found in a container.
struct Found {
    container: TextRef,
    /// Char offset in the container.
    offset: usize,
    /// Flat position.
    flat: usize,
    name: String,
}

impl Document {
    /// Inserts a variable named `name` at flat position `pos`, in the format typing there
    /// would get (never a link). Returns the caret after it.
    pub fn insert_variable_at(
        &self,
        outline: &Outline,
        pos: usize,
        name: &str,
    ) -> Result<usize, ModelError> {
        let name = clean_name(name).ok_or(ModelError::EmptyVariableName)?;
        let pos = outline.snap(pos);
        let format = CharFormat {
            link: None,
            ..self.char_format_at(outline, pos, pos)
        };
        let loc = outline.locate(pos);
        self.put_variable(&loc.container, loc.offset, &name, &format)?;
        self.doc.commit();
        Ok(pos + 1)
    }

    /// Turns the text between two flat positions into a variable named `name`, in the format
    /// of its first character (never a link). Both ends must be in one paragraph. Returns the
    /// caret after the variable.
    pub fn replace_with_variable(
        &self,
        outline: &Outline,
        a: usize,
        b: usize,
        name: &str,
    ) -> Result<usize, ModelError> {
        let name = clean_name(name).ok_or(ModelError::EmptyVariableName)?;
        let (lo, hi) = (a.min(b), a.max(b));
        let (Some((i, from)), Some((j, to))) = (outline.slot_at(lo), outline.slot_at(hi)) else {
            return Err(ModelError::VariableAcrossParagraphs);
        };
        if i != j {
            return Err(ModelError::VariableAcrossParagraphs);
        }
        let slot = &outline.slots[i];
        self.swap_for_variable(&slot.container, slot.offset + from, to - from, &name)?;
        self.doc.commit();
        Ok(lo + 1)
    }

    /// Every variable, in reading order: body and cells, then header, footer and footnotes.
    pub fn variables(&self, outline: &Outline) -> Vec<VariableRef> {
        self.find_variables(outline, None)
            .into_iter()
            .map(|f| VariableRef {
                pos: f.flat,
                name: f.name,
            })
            .collect()
    }

    /// The name of the variable whose placeholder is just after flat position `pos`.
    pub fn variable_at(&self, outline: &Outline, pos: usize) -> Option<String> {
        let (i, off) = outline.slot_at(pos)?;
        let slot = &outline.slots[i];
        if slot.text.chars().nth(off) != Some(IMAGE_PLACEHOLDER) {
            return None;
        }
        let text = self.existing_container(&slot.container)?;
        mark_value(&text, slot.offset + off, VARIABLE_MARK)
    }

    /// Renames every variable called `from` (by [`variable_key`]) to `to`, as one change.
    /// Returns how many were renamed.
    pub fn rename_variable(
        &self,
        outline: &Outline,
        from: &str,
        to: &str,
    ) -> Result<usize, ModelError> {
        let to = clean_name(to).ok_or(ModelError::EmptyVariableName)?;
        let found = self.find_variables(outline, Some(&variable_key(from)));
        for f in &found {
            self.container(&f.container)?
                .mark(f.offset..f.offset + 1, VARIABLE_MARK, to.as_str())
                .map_err(crdt)?;
        }
        if !found.is_empty() {
            self.doc.commit();
        }
        Ok(found.len())
    }

    /// Removes every variable called `name` (by [`variable_key`]) from the text, as one
    /// change. Returns how many were removed.
    pub fn remove_variable(&self, outline: &Outline, name: &str) -> Result<usize, ModelError> {
        let found = self.find_variables(outline, Some(&variable_key(name)));
        // Last first, so the offsets still to come stay where they were.
        for f in found.iter().rev() {
            self.raw_delete(&f.container, f.offset..f.offset + 1)?;
        }
        if !found.is_empty() {
            self.doc.commit();
        }
        Ok(found.len())
    }

    /// Every place `needle` is written, as flat ranges in reading order (body and cells, then
    /// header, footer and footnotes). Matches are exact (case too), within one paragraph, and
    /// don't overlap. None for an empty needle or one with a line break.
    pub fn find_text(&self, outline: &Outline, needle: &str) -> Vec<Range<usize>> {
        self.find_places(outline, needle)
            .into_iter()
            .map(|(i, r)| {
                let flat = outline.slots[i].flat;
                flat + r.start..flat + r.end
            })
            .collect()
    }

    /// Turns every place `needle` is written ([`Document::find_text`]) into a variable named
    /// `name`, as one change. Returns how many places were changed.
    pub fn text_to_variable(
        &self,
        outline: &Outline,
        needle: &str,
        name: &str,
    ) -> Result<usize, ModelError> {
        let name = clean_name(name).ok_or(ModelError::EmptyVariableName)?;
        let places = self.find_places(outline, needle);
        // Last first: an earlier place in the same container keeps its offset.
        for (i, r) in places.iter().rev() {
            let slot = &outline.slots[*i];
            self.swap_for_variable(&slot.container, slot.offset + r.start, r.len(), &name)?;
        }
        if !places.is_empty() {
            self.doc.commit();
        }
        Ok(places.len())
    }

    /// Turns every variable into ordinary text: its value from `values` (keyed by
    /// [`variable_key`]), or [`BLANK`] when it has none or only spaces. The text takes the
    /// variable's format, so a long value wraps like the text around it. With `mark`, the
    /// text is marked with the variable's name for the screen ([`FilledRun`]). One change;
    /// returns how many variables were filled in.
    ///
    /// For a copy of the document: the variables are gone afterwards.
    pub fn fill_variables(
        &self,
        outline: &Outline,
        values: &HashMap<String, String>,
        mark: bool,
    ) -> Result<usize, ModelError> {
        let found = self.find_variables(outline, None);
        for f in found.iter().rev() {
            let text = self.container(&f.container)?;
            let format = self.char_format_in(&text, f.offset);
            let value = values
                .get(&variable_key(&f.name))
                .and_then(|v| clean_value(v))
                .unwrap_or_else(|| BLANK.to_string());
            self.raw_delete(&f.container, f.offset..f.offset + 1)?;
            self.raw_insert(&f.container, f.offset, &value, Some(&format))?;
            if mark {
                let n = value.chars().count();
                text.mark(f.offset..f.offset + n, FILLED_MARK, f.name.as_str())
                    .map_err(crdt)?;
            }
        }
        if !found.is_empty() {
            self.doc.commit();
        }
        Ok(found.len())
    }

    /// The variable a filled-in value next to flat position `pos` came from (the character
    /// after it, else the one before), when the document was filled with `mark`.
    pub fn filled_at(&self, outline: &Outline, pos: usize) -> Option<String> {
        let (i, off) = outline.slot_at(pos)?;
        let slot = &outline.slots[i];
        let text = self.existing_container(&slot.container)?;
        let n = slot.text.chars().count();
        let after = (off < n)
            .then(|| mark_value(&text, slot.offset + off, FILLED_MARK))
            .flatten();
        after.or_else(|| {
            off.checked_sub(1)
                .and_then(|k| mark_value(&text, slot.offset + k, FILLED_MARK))
        })
    }

    /// Writes a variable's placeholder at `offset` of a container, in `format`, without
    /// committing.
    pub(crate) fn put_variable(
        &self,
        container: &TextRef,
        offset: usize,
        name: &str,
        format: &CharFormat,
    ) -> Result<(), ModelError> {
        // Raw insert: `insert_at` drops placeholder characters, which typing must never add.
        self.raw_insert(
            container,
            offset,
            &IMAGE_PLACEHOLDER.to_string(),
            Some(format),
        )?;
        self.container(container)?
            .mark(offset..offset + 1, VARIABLE_MARK, name)
            .map_err(crdt)
    }

    /// Replaces `len` chars at `offset` of a container with a variable in the first one's
    /// format (never a link), without committing.
    fn swap_for_variable(
        &self,
        container: &TextRef,
        offset: usize,
        len: usize,
        name: &str,
    ) -> Result<(), ModelError> {
        let text = self.container(container)?;
        let format = CharFormat {
            link: None,
            ..self.char_format_in(&text, offset)
        };
        self.raw_delete(container, offset..offset + len)?;
        self.put_variable(container, offset, name, &format)
    }

    /// Variables in reading order; only those whose key is `key`, when given.
    fn find_variables(&self, outline: &Outline, key: Option<&str>) -> Vec<Found> {
        let mut out = Vec::new();
        for slot in &outline.slots {
            if !slot.text.contains(IMAGE_PLACEHOLDER) {
                continue;
            }
            let Some(text) = self.existing_container(&slot.container) else {
                continue;
            };
            for (k, ch) in slot.text.chars().enumerate() {
                if ch != IMAGE_PLACEHOLDER {
                    continue;
                }
                let Some(name) = mark_value(&text, slot.offset + k, VARIABLE_MARK) else {
                    continue;
                };
                if key.is_some_and(|key| variable_key(&name) != key) {
                    continue;
                }
                out.push(Found {
                    container: slot.container.clone(),
                    offset: slot.offset + k,
                    flat: slot.flat + k,
                    name,
                });
            }
        }
        out
    }

    /// Where `needle` is written: `(slot index, char range in the slot)`, in reading order.
    fn find_places(&self, outline: &Outline, needle: &str) -> Vec<(usize, Range<usize>)> {
        if needle.is_empty() || needle.contains('\n') || needle.contains(IMAGE_PLACEHOLDER) {
            return Vec::new();
        }
        let len = needle.chars().count();
        let mut out = Vec::new();
        for (i, slot) in outline.slots.iter().enumerate() {
            for (byte, _) in slot.text.match_indices(needle) {
                let start = slot.text[..byte].chars().count();
                out.push((i, start..start + len));
            }
        }
        out
    }
}

/// The string value of mark `key` on char `i` of a text.
fn mark_value(text: &LoroText, i: usize, key: &str) -> Option<String> {
    attrs_of(text, i)
        .into_iter()
        .find(|(k, _)| k == key)
        .and_then(|(_, v)| v.as_string().map(|s| s.to_string()))
}

fn crdt(e: impl std::fmt::Display) -> ModelError {
    ModelError::Crdt(e.to_string())
}
