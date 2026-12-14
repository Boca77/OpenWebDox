/** Why a file couldn't be opened. */
export type DocxErrorCode =
  /** Not a .docx file. */
  | "not-docx"
  /** An old .doc, or a .docx with a password. */
  | "old-or-encrypted"
  | "damaged"
  | "too-large";

/** Thrown by `EditorView.importDocx`. `message` is in English; `code` is for showing your own. */
export class DocxError extends Error {
  override name = "DocxError";

  constructor(
    readonly code: DocxErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Something in a Word file the editor has no place for, and what became of it. */
export type DocxWarning =
  /** Tracked changes were accepted. */
  | "tracked-changes"
  /** Hidden text was left out. */
  | "hidden-text"
  /** Equations became plain text. */
  | "equations"
  /** Drawn shapes, charts and embedded files were left out. */
  | "shapes"
  /** Text boxes became ordinary paragraphs. */
  | "text-boxes"
  /** Pictures that aren't PNG or JPEG, or aren't in the file, were left out. */
  | "pictures"
  /** Cropped pictures show whole; ones placed on the page moved to their text. */
  | "picture-placement"
  /** Merged table cells were split. */
  | "merged-cells"
  /** Tables inside tables, headers, footers or notes became paragraphs. */
  | "nested-tables"
  /** Background colours, borders and column widths were left out. */
  | "shading"
  /** Exact line heights became the nearest line spacing. */
  | "line-heights"
  /** Custom tab stops were left out. */
  | "tab-stops"
  /** Small caps, outlines and the like were left out. */
  | "text-effects"
  /** Numbering like "1.1" or "IV)" became the editor's own. */
  | "numbering"
  /** One page setup applies where parts of the document had their own, or columns. */
  | "sections"
  /** Separate first-page or even-page headers and footers were left out. */
  | "header-variants"
  /** Endnotes became footnotes. */
  | "endnotes"
  /** Some characters of symbol fonts weren't recognised. */
  | "symbols";
