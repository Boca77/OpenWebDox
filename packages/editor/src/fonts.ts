/** Why a font file couldn't be added. */
export type FontErrorCode =
  /** A WOFF or WOFF2 web font: the editor needs the TTF or OTF file it was made from. */
  | "web-font"
  /** Not a font file, or a damaged one. */
  | "not-a-font";

/** Thrown by `EditorView.addFont`. `message` is in English; `code` is for showing your own. */
export class FontError extends Error {
  override name = "FontError";

  constructor(
    readonly code: FontErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Whether a file starts like a WOFF or WOFF2 web font. */
export function isWebFont(data: Uint8Array): boolean {
  const tag = String.fromCharCode(...data.subarray(0, 4));
  return tag === "wOFF" || tag === "wOF2";
}
