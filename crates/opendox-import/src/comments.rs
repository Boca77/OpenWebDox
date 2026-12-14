//! Comments: their text, who wrote them and when, and which are replies. Where they are in the
//! text is marked there (see [`crate::body`]).

use std::collections::HashMap;

use opendox_model::ContentComment;
use roxmltree::Node;

use crate::xml::{on, NodeExt};

#[derive(Default)]
pub(crate) struct Comments {
    /// Comments that aren't replies.
    pub list: Vec<ContentComment>,
    /// Word's id to the index in `list`.
    pub by_id: HashMap<String, usize>,
}

impl Comments {
    /// `extended` is the newer part that says which comments are replies or resolved.
    pub(crate) fn parse(comments: Option<Node>, extended: Option<Node>) -> Comments {
        let mut out = Comments::default();
        let Some(root) = comments else {
            return out;
        };
        // By the id of a comment's last paragraph: its parent's, and whether it's resolved.
        let threads: HashMap<&str, (Option<&str>, bool)> = extended
            .iter()
            .flat_map(|r| r.kids())
            .filter_map(|e| {
                let done = e.attr("done").is_some() && on(e.attr("done"));
                Some((e.attr("paraId")?, (e.attr("paraIdParent"), done)))
            })
            .collect();
        let mut by_para: HashMap<&str, usize> = HashMap::new();
        let mut replies: Vec<(&str, ContentComment)> = Vec::new();
        for c in root.kids().filter(|k| k.local() == "comment") {
            let Some(id) = c.attr("id") else {
                continue;
            };
            let para = c
                .all("p")
                .last()
                .and_then(|p| p.attr("paraId"))
                .unwrap_or_default();
            let (parent, resolved) = threads.get(para).copied().unwrap_or_default();
            let comment = ContentComment {
                author: c.attr("author").unwrap_or_default().to_owned(),
                text: plain_text(c),
                created: c.attr("date").and_then(date).unwrap_or(0.0),
                resolved,
                replies: Vec::new(),
            };
            match parent {
                Some(parent) => replies.push((parent, comment)),
                None => {
                    by_para.insert(para, out.list.len());
                    out.by_id.insert(id.to_owned(), out.list.len());
                    out.list.push(comment);
                }
            }
        }
        for (parent, r) in replies {
            // Word's threads are one level deep, as the editor's are.
            if let Some(&i) = by_para.get(parent) {
                out.list[i].replies.push((r.author, r.text, r.created));
            }
        }
        out
    }
}

/// The text of every paragraph in `n`, on lines of its own.
fn plain_text(n: Node) -> String {
    let lines: Vec<String> = n
        .all("p")
        .map(|p| {
            p.descendants()
                .filter_map(|e| match e.local() {
                    "t" => e.text(),
                    "tab" if e.parent().is_some_and(|r| r.local() == "r") => Some("\t"),
                    "br" | "cr" => Some("\n"),
                    _ => None,
                })
                .collect()
        })
        .collect();
    lines.join("\n").trim().to_owned()
}

/// `2026-10-25T13:45:00Z` as milliseconds since the Unix epoch. Word writes local time
/// without saying which zone, so this can be hours off; it's the best there is.
fn date(s: &str) -> Option<f64> {
    let n = |r: std::ops::Range<usize>| s.get(r)?.parse::<i64>().ok();
    let (year, month, day) = (n(0..4)?, n(5..7)?, n(8..10)?);
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    // Days from the civil date (Howard Hinnant's algorithm).
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y.rem_euclid(400);
    let mp = (month + 9) % 12;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + (153 * mp + 2) / 5 + day - 1;
    let days = era * 146_097 + doe - 719_468;
    let time = n(11..13).unwrap_or(0) * 3600 + n(14..16).unwrap_or(0) * 60 + n(17..19).unwrap_or(0);
    Some((days * 86_400 + time) as f64 * 1000.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates() {
        assert_eq!(date("1970-01-01T00:00:00Z"), Some(0.0));
        assert_eq!(date("2026-10-25T13:45:00Z"), Some(1_792_935_900_000.0));
        assert_eq!(date("2024-02-29"), Some(1_709_164_800_000.0));
        assert_eq!(date("2024-13-01"), None);
        assert_eq!(date("nonsense"), None);
        assert_eq!(date("дата без"), None);
    }
}
