//! Documents out of the server, for the application's backend (search, archiving, mailing a
//! PDF): `GET /doc/{id}/export?format=pdf|docx|txt`.
//!
//! PDFs are laid out by the same engine the browser runs, natively, so they match what people
//! see in the editor, provided the server has the same fonts ([`ExportFonts::load_dir`]) and
//! default font ([`ExportFonts::family`]) as the editor page.

use std::path::Path;

use opendox_wasm::Editor;

/// What an export can be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    Pdf,
    Docx,
    /// Plain text: paragraphs and table cells on their own lines.
    Text,
}

impl ExportFormat {
    /// `pdf`, `docx` or `txt` (also `text`).
    pub fn parse(s: &str) -> Option<Self> {
        match s.to_ascii_lowercase().as_str() {
            "pdf" => Some(Self::Pdf),
            "docx" => Some(Self::Docx),
            "txt" | "text" => Some(Self::Text),
            _ => None,
        }
    }

    pub fn content_type(self) -> &'static str {
        match self {
            Self::Pdf => "application/pdf",
            Self::Docx => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            Self::Text => "text/plain; charset=utf-8",
        }
    }

    pub fn extension(self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::Docx => "docx",
            Self::Text => "txt",
        }
    }
}

/// The fonts and default text style exports lay documents out with. Match the editor page:
/// the same font files, the same default family list and size.
#[derive(Clone)]
pub struct ExportFonts {
    files: Vec<Vec<u8>>,
    /// CSS-style family list for text without a font of its own.
    pub family: String,
    /// Default size in points.
    pub size: f32,
    /// Family for list bullets and checkboxes, which text fonts lack.
    pub symbol_family: Option<String>,
}

impl std::fmt::Debug for ExportFonts {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ExportFonts")
            .field("files", &self.files.len())
            .field("family", &self.family)
            .field("size", &self.size)
            .finish()
    }
}

/// The opendox demo's defaults: Noto Sans 11 pt, with Arabic and emoji fallbacks.
pub const DEFAULT_FAMILY: &str = "Noto Sans, Noto Sans Arabic, Noto Emoji";
pub const DEFAULT_SIZE: f32 = 11.0;
pub const DEFAULT_SYMBOL_FAMILY: &str = "Noto Sans Symbols 2";

impl Default for ExportFonts {
    /// No fonts: .docx and text exports work, PDFs are refused.
    fn default() -> Self {
        Self {
            files: Vec::new(),
            family: DEFAULT_FAMILY.into(),
            size: DEFAULT_SIZE,
            symbol_family: Some(DEFAULT_SYMBOL_FAMILY.into()),
        }
    }
}

impl ExportFonts {
    /// Every `.ttf`, `.otf` and `.ttc` file in `dir` (not its subfolders), in file-name order
    /// so layout never depends on directory listing order.
    pub fn load_dir(dir: &Path) -> Result<Self, String> {
        let mut paths: Vec<_> = std::fs::read_dir(dir)
            .map_err(|e| format!("{}: {e}", dir.display()))?
            .filter_map(Result::ok)
            .map(|e| e.path())
            .filter(|p| {
                p.extension().and_then(|x| x.to_str()).is_some_and(|x| {
                    matches!(x.to_ascii_lowercase().as_str(), "ttf" | "otf" | "ttc")
                })
            })
            .collect();
        paths.sort();
        let files = paths
            .iter()
            .map(|p| std::fs::read(p).map_err(|e| format!("{}: {e}", p.display())))
            .collect::<Result<Vec<_>, _>>()?;
        if files.is_empty() {
            return Err(format!("no font files (.ttf, .otf) in {}", dir.display()));
        }
        Ok(Self {
            files,
            ..Self::default()
        })
    }

    /// These font files (TrueType or OpenType), in this order.
    pub fn from_files(files: Vec<Vec<u8>>) -> Self {
        Self {
            files,
            ..Self::default()
        }
    }

    /// Number of font files loaded.
    pub fn count(&self) -> usize {
        self.files.len()
    }
}

/// Why an export failed.
#[derive(Debug, thiserror::Error)]
pub enum ExportFailure {
    #[error("PDF export needs fonts: start the server with --fonts DIR (or OPENDOX_FONTS)")]
    NoFonts,
    #[error("the stored document could not be read: {0}")]
    Document(String),
    #[error("export failed: {0}")]
    Export(String),
}

/// Exports a document state (a snapshot from [`crate::Hub::document_state`]). `title` goes in
/// the PDF's or .docx's metadata. CPU-bound: call it from a blocking thread.
pub fn export(
    state: &[u8],
    format: ExportFormat,
    fonts: &ExportFonts,
    title: &str,
) -> Result<Vec<u8>, ExportFailure> {
    if format == ExportFormat::Pdf && fonts.files.is_empty() {
        return Err(ExportFailure::NoFonts);
    }
    let mut editor = Editor::new();
    editor
        .load_snapshot(state)
        .map_err(|e| ExportFailure::Document(e.to_string()))?;
    editor.set_default_font(fonts.family.clone(), fonts.size);
    match format {
        ExportFormat::Text => Ok(editor.text().into_bytes()),
        ExportFormat::Docx => editor
            .docx_bytes(title)
            .map_err(|e| ExportFailure::Export(e.to_string())),
        ExportFormat::Pdf => {
            for f in &fonts.files {
                editor.register_font(f.clone());
            }
            if let Some(symbols) = &fonts.symbol_family {
                editor.set_symbol_font(symbols.clone());
            }
            editor
                .pdf_bytes(title)
                .map_err(|e| ExportFailure::Export(e.to_string()))
        }
    }
}
