//! The parts of a .docx and how they refer to each other.

use std::collections::HashMap;

use roxmltree::{Document, ParsingOptions};

use crate::xml::{decode, NodeExt};
use crate::zip::Zip;
use crate::ImportError;

/// The most elements and texts one part may have. A thousand pages are about two million.
const MAX_NODES: u32 = 8_000_000;

/// A reference from a part to another, or to somewhere outside the file.
pub(crate) struct Rel {
    /// `image`, `hyperlink`, `styles`, …: the end of the relationship type's URL.
    pub kind: String,
    /// A part's full name, or a URL if `external`.
    pub target: String,
    pub external: bool,
}

/// A part's text and what it refers to.
pub(crate) struct Part {
    pub xml: String,
    pub rels: HashMap<String, Rel>,
}

impl Part {
    /// `None` if the file has no such part.
    pub(crate) fn load(zip: &Zip, name: &str) -> Result<Option<Part>, ImportError> {
        let Some(bytes) = zip.read(name)? else {
            return Ok(None);
        };
        Ok(Some(Part {
            xml: decode(&bytes),
            rels: rels(zip, name)?,
        }))
    }

    pub(crate) fn parse(&self) -> Result<Document<'_>, ImportError> {
        let options = ParsingOptions {
            nodes_limit: MAX_NODES,
            ..Default::default()
        };
        Document::parse_with_options(&self.xml, options).map_err(|e| match e {
            roxmltree::Error::NodesLimitReached => ImportError::TooLarge,
            e => ImportError::Damaged(e.to_string()),
        })
    }
}

/// What a part (or the file itself, for the empty name) refers to, by relationship id.
pub(crate) fn rels(zip: &Zip, part: &str) -> Result<HashMap<String, Rel>, ImportError> {
    let (dir, file) = part.rsplit_once('/').unwrap_or(("", part));
    let sep = if dir.is_empty() { "" } else { "/" };
    let Some(bytes) = zip.read(&format!("{dir}{sep}_rels/{file}.rels"))? else {
        return Ok(HashMap::new());
    };
    let xml = decode(&bytes);
    // Without them links and pictures are missing, but the text is still there.
    let Ok(doc) = Document::parse(&xml) else {
        return Ok(HashMap::new());
    };
    Ok(doc
        .root_element()
        .kids()
        .filter_map(|r| {
            let target = r.attr("Target")?;
            let external = r.attr("TargetMode") == Some("External");
            let rel = Rel {
                kind: r.attr("Type")?.rsplit('/').next()?.to_owned(),
                target: if external {
                    target.to_owned()
                } else {
                    resolve(dir, target)
                },
                external,
            };
            Some((r.attr("Id")?.to_owned(), rel))
        })
        .collect())
}

/// A part name relative to the folder `dir`; one starting with `/` is from the top.
fn resolve(dir: &str, target: &str) -> String {
    let mut path: Vec<&str> = if target.starts_with('/') {
        Vec::new()
    } else {
        dir.split('/').filter(|s| !s.is_empty()).collect()
    };
    for step in target.split('/') {
        match step {
            "" | "." => {}
            ".." => {
                path.pop();
            }
            s => path.push(s),
        }
    }
    path.join("/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn targets_resolve_like_paths() {
        assert_eq!(resolve("word", "media/a.png"), "word/media/a.png");
        assert_eq!(resolve("word", "../media/a.png"), "media/a.png");
        assert_eq!(resolve("word", "/word/styles.xml"), "word/styles.xml");
        assert_eq!(resolve("", "word/document.xml"), "word/document.xml");
        assert_eq!(resolve("", "../../x"), "x");
    }
}
