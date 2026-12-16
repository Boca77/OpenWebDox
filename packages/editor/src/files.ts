/**
 * Opening a Word file and downloading the document as PDF or Word. Opening replaces the
 * document (one undo brings the old one back); what Word had that the editor can't show is
 * listed in a dialog, and files that can't be opened say why.
 */

import { DocxError, type DocxWarning } from "./docx.js";
import { stringsFor, say, type EditorLanguage, type EditorStringKey, type EditorStrings } from "./strings.js";
import { Dialog, Kit, toast, type ComponentOptions } from "./ui.js";
import type { EditorView } from "./view.js";

/** What downloads need from the engine. */
export interface ExportEngine {
  export_pdf(title: string): Uint8Array;
  export_docx(title: string): Uint8Array;
}

export type DownloadFormat = "pdf" | "docx";

export interface DocumentFilesOptions extends ComponentOptions {
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
  /** The document's title, written into the files (default "Untitled"). */
  title?: string | (() => string);
  /** A download's file name, without the extension (default: the title). */
  fileName?: (format: DownloadFormat) => string;
  /** Downloads wait for this, so a PDF never embeds stand-in glyphs (`fontsLoaded`). */
  ready?: Promise<unknown>;
  /** After a Word file has been opened. */
  onOpened?: (file: File, warnings: DocxWarning[]) => void;
}

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export class DocumentFiles {
  /** The hidden file input {@link open} clicks. */
  readonly input: HTMLInputElement;
  readonly report: Dialog;
  /** Downloads wait for this (see {@link DocumentFilesOptions.ready}). */
  ready: Promise<unknown>;
  private readonly kit: Kit;
  private readonly s: EditorStrings;
  private readonly list: HTMLUListElement;

  constructor(
    private readonly view: EditorView,
    private readonly engine: ExportEngine,
    private readonly options: DocumentFilesOptions = {},
  ) {
    const kit = (this.kit = new Kit(options));
    const s = (this.s = stringsFor(options.language ?? "en", options.strings));
    this.ready = options.ready ?? Promise.resolve();
    this.input = kit.el("input", "opendox-file-input", undefined, { type: "file", accept: `.docx,${DOCX}` });
    this.input.hidden = true;
    kit.name(this.input, "open-file");
    document.body.append(this.input);
    kit.later(() => this.input.remove());
    kit.listen(this.input, "change", () => {
      const file = this.input.files?.[0];
      // Cleared so choosing the same file again opens it again.
      this.input.value = "";
      if (file) void this.openFile(file);
    });

    const report = (this.report = new Dialog(kit, "opened", s["opened.title"], s.close));
    report.overlay.classList.add("opendox-ui");
    const intro = document.createElement("p");
    intro.textContent = s["opened.intro"];
    intro.id = kit.idOf("opened-intro") ?? `opendox-opened-intro-${++uid}`;
    report.box.setAttribute("aria-describedby", intro.id);
    this.list = kit.el("ul", null);
    kit.name(this.list, "opened-list");
    report.body.append(intro, this.list);
    const undo = kit.textButton(s["opened.undo"], "secondary", () => {
      report.close();
      view.undo();
    });
    kit.name(undo, "opened-undo");
    const keep = kit.textButton(s["opened.keep"], "primary", () => report.close());
    keep.dataset.autofocus = "";
    report.footer.append(undo, keep);
  }

  /** Asks for a Word file and opens it. */
  open(): void {
    if (!this.view.readOnly) this.input.click();
  }

  /** Opens a Word file in place of the document. Returns whether it opened. */
  async openFile(file: Blob & { name?: string }): Promise<boolean> {
    let warnings: DocxWarning[];
    try {
      warnings = this.view.importDocx(await file.arrayBuffer());
    } catch (e) {
      if (!(e instanceof DocxError)) throw e;
      toast(this.kit, this.s[`open.${e.code}` as EditorStringKey] ?? e.message, "danger");
      return false;
    }
    window.scrollTo(0, 0);
    this.view.focusEditor();
    const name = file.name ?? "";
    if (warnings.length === 0) toast(this.kit, say(this.s, "open.done", { file: name }));
    else {
      this.list.replaceChildren(
        ...warnings.map((w) => {
          const li = document.createElement("li");
          li.textContent = this.s[`opened.${w}` as EditorStringKey] ?? w;
          return li;
        }),
      );
      this.report.open();
    }
    if (file instanceof File) this.options.onOpened?.(file, warnings);
    return true;
  }

  /** Downloads the document as PDF (exactly as laid out) or Word. */
  async download(format: DownloadFormat): Promise<void> {
    await this.ready;
    const title = this.title();
    const bytes = format === "pdf" ? this.engine.export_pdf(title) : this.engine.export_docx(title);
    const name = `${this.options.fileName?.(format) ?? safeName(title)}.${format}`;
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: format === "pdf" ? "application/pdf" : DOCX }));
    const a = Object.assign(document.createElement("a"), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  destroy(): void {
    this.kit.dispose();
  }

  private title(): string {
    const t = this.options.title;
    return (typeof t === "function" ? t() : t) || this.s["doc.untitled"];
  }
}

/** A title made safe as a file name on every system. */
function safeName(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, 200);
  return name || "document";
}

let uid = 0;
