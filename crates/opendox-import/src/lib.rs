//! Reads files other programs wrote into an opendox document.
//!
//! [`docx()`] turns a Word file into a [`Content`], which
//! [`Document::replace_content`](opendox_model::Document::replace_content) writes into a
//! document as one change. The editor has fewer features than Word: what it has no place for is
//! left out or brought in as the nearest thing it has, and reported as a [`Warning`], so a
//! person importing a file is told what to check.
//!
//! Files come from strangers. Everything here is bounded (unpacked size, nesting, table
//! width), nothing is fetched, and a damaged part is left out instead of failing the file where
//! that's possible.

mod body;
mod comments;
mod drawing;
mod numbering;
mod package;
mod styles;
mod symbols;
mod xml;
mod zip;

use std::collections::BTreeSet;

use opendox_model::Content;

pub use body::docx;

/// Settings for [`docx()`].
#[derive(Debug, Clone)]
pub struct DocxOptions<'a> {
    /// The editor's default font as a CSS-style family list. Text in one of these fonts is
    /// left without a font of its own, so it follows the editor's default.
    pub default_font: &'a str,
    /// The editor's default font size in points. Text of this size is left without its own.
    pub default_size: f32,
}

/// What [`docx()`] read.
#[derive(Debug, Clone, PartialEq)]
pub struct Imported {
    pub content: Content,
    /// What couldn't be brought in as it was, each once.
    pub warnings: Vec<Warning>,
}

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ImportError {
    /// Not a .docx at all.
    #[error("this isn't a Word .docx file")]
    NotDocx,
    /// The older binary format, or a .docx with a password: both are the same kind of
    /// container, which only Word can open.
    #[error("this is an old .doc file or has a password; save it as .docx without one")]
    OldOrEncrypted,
    /// A .docx that can't be read.
    #[error("the Word file is damaged: {0}")]
    Damaged(String),
    /// More than the importer is willing to unpack.
    #[error("the Word file is too large")]
    TooLarge,
}

impl ImportError {
    /// A stable name for it, for looking up a message to show.
    pub fn key(&self) -> &'static str {
        match self {
            ImportError::NotDocx => "not-docx",
            ImportError::OldOrEncrypted => "old-or-encrypted",
            ImportError::Damaged(_) => "damaged",
            ImportError::TooLarge => "too-large",
        }
    }
}

macro_rules! warnings {
    ($($(#[$doc:meta])* $name:ident = $key:literal,)*) => {
        /// Something in the file the editor has no place for.
        #[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
        pub enum Warning {
            $($(#[$doc])* $name,)*
        }

        impl Warning {
            pub const ALL: &'static [Warning] = &[$(Warning::$name,)*];

            /// A stable name for it, for looking up a message to show.
            pub fn key(self) -> &'static str {
                match self {
                    $(Warning::$name => $key,)*
                }
            }
        }
    };
}

warnings! {
    /// Tracked changes were accepted: insertions kept, deletions gone.
    TrackedChanges = "tracked-changes",
    /// Hidden text was left out.
    HiddenText = "hidden-text",
    /// Equations became plain text.
    Equations = "equations",
    /// Drawn shapes, charts, SmartArt and embedded files were left out.
    Shapes = "shapes",
    /// Text boxes became ordinary paragraphs.
    TextBoxes = "text-boxes",
    /// Pictures that aren't PNG or JPEG, or aren't in the file, were left out.
    Pictures = "pictures",
    /// Pictures were cropped, or placed relative to the page: they show whole, near their text.
    PicturePlacement = "picture-placement",
    /// Merged table cells were split up again.
    MergedCells = "merged-cells",
    /// Tables inside tables, headers, footers or notes became paragraphs.
    NestedTables = "nested-tables",
    /// Background colours, borders and column widths were left out.
    Shading = "shading",
    /// Exact line heights became the nearest line spacing.
    LineHeights = "line-heights",
    /// Custom tab stops were left out.
    TabStops = "tab-stops",
    /// Small caps, all caps, outlines and the like were left out.
    TextEffects = "text-effects",
    /// Numbering like "1.1" or "IV)" became the editor's own, or starts at 1.
    Numbering = "numbering",
    /// Parts of the document had different page sizes, or columns: one page setup applies.
    Sections = "sections",
    /// Separate headers or footers for the first page or even pages were left out.
    HeaderVariants = "header-variants",
    /// Endnotes became footnotes.
    Endnotes = "endnotes",
    /// Some characters of symbol fonts couldn't be recognised.
    Symbols = "symbols",
}

/// Warnings met so far.
#[derive(Default)]
pub(crate) struct Warnings(std::cell::RefCell<BTreeSet<Warning>>);

impl Warnings {
    pub(crate) fn add(&self, w: Warning) {
        self.0.borrow_mut().insert(w);
    }

    pub(crate) fn list(&self) -> Vec<Warning> {
        self.0.borrow().iter().copied().collect()
    }
}
