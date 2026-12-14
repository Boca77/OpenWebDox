//! Reading the ZIP container of a .docx: stored and deflated entries, found through the central
//! directory. No ZIP64 (no real document needs it) and no encryption.

use std::cell::Cell;
use std::collections::HashMap;

use miniz_oxide::inflate::{decompress_to_vec_with_limit, TINFLStatus};

use crate::ImportError;

/// The most all entries read may unpack to. A ZIP can expand a thousandfold, so this can't be
/// judged from the file's size.
const MAX_UNPACKED: usize = 256 << 20;

struct Entry {
    method: u16,
    packed: usize,
    offset: usize,
}

pub(crate) struct Zip<'a> {
    data: &'a [u8],
    /// By lower-case name: part names are compared without case.
    entries: HashMap<String, Entry>,
    left: Cell<usize>,
}

fn u16_at(d: &[u8], at: usize) -> Option<usize> {
    let b = d.get(at..at.checked_add(2)?)?;
    Some(usize::from(u16::from_le_bytes([b[0], b[1]])))
}

fn u32_at(d: &[u8], at: usize) -> Option<usize> {
    let b = d.get(at..at.checked_add(4)?)?;
    Some(u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
}

impl<'a> Zip<'a> {
    pub(crate) fn open(data: &'a [u8]) -> Result<Zip<'a>, ImportError> {
        // OLE compound file: a .doc, or an encrypted .docx.
        if data.starts_with(&[0xD0, 0xCF, 0x11, 0xE0]) {
            return Err(ImportError::OldOrEncrypted);
        }
        if !data.starts_with(b"PK") {
            return Err(ImportError::NotDocx);
        }
        let cut = || ImportError::Damaged("it's cut short".into());
        // The end record is the last thing in the file but for a comment of up to 64 KB.
        let from = data.len().saturating_sub(22 + 0xFFFF);
        let end = (from..data.len().saturating_sub(21))
            .rev()
            .find(|&i| data[i..].starts_with(b"PK\x05\x06"))
            .ok_or_else(cut)?;
        let count = u16_at(data, end + 10).ok_or_else(cut)?;
        let mut at = u32_at(data, end + 16).ok_or_else(cut)?;
        let mut entries = HashMap::new();
        for _ in 0..count {
            if !data.get(at..).is_some_and(|d| d.starts_with(b"PK\x01\x02")) {
                return Err(cut());
            }
            let header = || {
                let name_len = u16_at(data, at + 28)?;
                let name = data.get(at + 46..at + 46 + name_len)?;
                let entry = Entry {
                    method: u16_at(data, at + 10)? as u16,
                    packed: u32_at(data, at + 20)?,
                    offset: u32_at(data, at + 42)?,
                };
                let next = at + 46 + name_len + u16_at(data, at + 30)? + u16_at(data, at + 32)?;
                Some((name, entry, next))
            };
            let (name, entry, next) = header().ok_or_else(cut)?;
            let name = String::from_utf8_lossy(name).replace('\\', "/");
            entries.insert(name.to_lowercase(), entry);
            at = next;
        }
        Ok(Zip {
            data,
            entries,
            left: Cell::new(MAX_UNPACKED),
        })
    }

    /// The contents of an entry; `None` if there's no such entry.
    pub(crate) fn read(&self, name: &str) -> Result<Option<Vec<u8>>, ImportError> {
        let Some(e) = self.entries.get(&name.to_lowercase()) else {
            return Ok(None);
        };
        let damaged = || ImportError::Damaged(format!("{name} can't be unpacked"));
        // The local header repeats the name and has extra data of its own length.
        let packed = (|| {
            let d = self.data;
            if !d.get(e.offset..)?.starts_with(b"PK\x03\x04") {
                return None;
            }
            let start = e.offset + 30 + u16_at(d, e.offset + 26)? + u16_at(d, e.offset + 28)?;
            d.get(start..start.checked_add(e.packed)?)
        })()
        .ok_or_else(damaged)?;
        let left = self.left.get();
        let out = match e.method {
            0 if packed.len() <= left => packed.to_vec(),
            0 => return Err(ImportError::TooLarge),
            8 => match decompress_to_vec_with_limit(packed, left) {
                Ok(v) => v,
                Err(e) if e.status == TINFLStatus::HasMoreOutput => {
                    return Err(ImportError::TooLarge)
                }
                Err(_) => return Err(damaged()),
            },
            _ => return Err(damaged()),
        };
        self.left.set(left - out.len());
        Ok(Some(out))
    }
}
