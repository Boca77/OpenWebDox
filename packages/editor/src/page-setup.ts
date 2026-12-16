/** The Page setup dialog: paper size, orientation and margins, shared with everyone editing. */

import { say, stringsFor, type EditorLanguage, type EditorStrings } from "./strings.js";
import { Dialog, Kit, type ComponentOptions } from "./ui.js";
import type { EditorView } from "./view.js";

export interface PageSetupOptions extends ComponentOptions {
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
  /** Language for numbers (default: the page's `lang`). */
  locale?: string;
  /** The paper sizes offered, in points (default Letter, Legal, Tabloid, A4, A5). */
  papers?: readonly PaperSize[];
  /** Margins in inches or centimetres (default: centimetres in Macedonian, else inches). */
  units?: "in" | "cm";
  /** The button that opens the dialog, kept told whether it's open (`aria-expanded`). */
  trigger?: HTMLElement;
}

/** A paper size, portrait, in points; `metric` shows it in centimetres. */
export interface PaperSize {
  name: string;
  width: number;
  height: number;
  metric?: boolean;
}

export const PAPER_SIZES: readonly PaperSize[] = [
  { name: "Letter", width: 612, height: 792 },
  { name: "Legal", width: 612, height: 1008 },
  { name: "Tabloid", width: 792, height: 1224 },
  { name: "A4", width: 595.28, height: 841.89, metric: true },
  { name: "A5", width: 419.53, height: 595.28, metric: true },
];

const SIDES = ["top", "bottom", "left", "right"] as const;
const PT_PER = { in: 72, cm: 72 / 2.54 } as const;

export class PageSetup {
  readonly dialog: Dialog;
  /** The button that opens the dialog, kept told whether it's open (`aria-expanded`). */
  trigger: HTMLElement | undefined;
  private readonly kit: Kit;
  private readonly paper: HTMLSelectElement;
  private readonly portrait: HTMLInputElement;
  private readonly landscape: HTMLInputElement;
  private readonly margins: Record<(typeof SIDES)[number], HTMLInputElement>;
  private readonly error: HTMLElement;
  private readonly papers: readonly PaperSize[];
  /** Points in one of the margins' units. */
  private readonly unit: number;

  constructor(
    private readonly view: EditorView,
    private readonly options: PageSetupOptions = {},
  ) {
    const kit = (this.kit = new Kit(options));
    this.trigger = options.trigger;
    const s = stringsFor(options.language ?? "en", options.strings);
    const locale = options.locale ?? (document.documentElement.lang || undefined);
    const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    this.papers = options.papers ?? PAPER_SIZES;
    const units = options.units ?? (options.language === "mk" ? "cm" : "in");
    this.unit = PT_PER[units];

    const dialog = (this.dialog = new Dialog(kit, "page-setup", s.setup, s.close, "form"));
    dialog.box.classList.add("opendox-page-setup");
    dialog.box.parentElement?.classList.add("opendox-ui");

    this.paper = kit.el("select", "opendox-ui-field", "field", { "aria-label": s["setup.paper"] });
    kit.name(this.paper, "paper");
    for (const p of this.papers) {
      const [w, h, unit] = p.metric ? [p.width / PT_PER.cm, p.height / PT_PER.cm, "cm"] : [p.width / PT_PER.in, p.height / PT_PER.in, "in"];
      this.paper.add(new Option(`${p.name} (${num.format(w)} × ${num.format(h)} ${unit})`, `${p.width}x${p.height}`));
    }
    const paperRow = this.row(s["setup.paper"], this.paper);

    const radios = kit.el("div", "opendox-orientation", undefined, { role: "radiogroup", "aria-label": s["setup.orientation"] });
    const radio = (value: string, label: string) => {
      const l = kit.el("label", null);
      const input = kit.el("input", null, undefined, { type: "radio", name: "orientation", value });
      const span = document.createElement("span");
      span.textContent = label;
      l.append(input, span);
      radios.append(l);
      return input;
    };
    this.portrait = radio("portrait", s["setup.portrait"]);
    this.landscape = radio("landscape", s["setup.landscape"]);

    const grid = kit.el("div", "opendox-margins");
    const label = { top: s["setup.top"], bottom: s["setup.bottom"], left: s["setup.left"], right: s["setup.right"] };
    this.margins = Object.fromEntries(
      SIDES.map((side) => {
        const input = kit.number(`margin-${side}`, { min: "0", step: units === "cm" ? "0.01" : "0.05" });
        grid.append(kit.field(label[side], input));
        return [side, input];
      }),
    ) as Record<(typeof SIDES)[number], HTMLInputElement>;

    this.error = kit.el("p", "opendox-ui-error", "error", { role: "alert" });
    kit.name(this.error, "page-setup-error");
    this.error.hidden = true;

    dialog.body.append(
      paperRow,
      this.row(s["setup.orientation"], radios),
      this.row(say(s, "setup.margins", { unit: units }), grid),
    );
    dialog.body.after(this.error);
    const cancel = kit.textButton(s.cancel, "secondary", () => dialog.close());
    kit.name(cancel, "page-setup-cancel");
    const save = kit.textButton(s.save, "primary");
    save.type = "submit";
    dialog.footer.append(cancel, save);

    kit.listen(dialog.box, "submit", (e: SubmitEvent) => {
      e.preventDefault();
      this.save(s["setup.error"]);
    });
    dialog.onClose = () => this.trigger?.setAttribute("aria-expanded", "false");
  }

  /** Opens the dialog showing the document's page setup. */
  open(): void {
    const p = this.view.pageSetup();
    const [short, long] = [Math.min(p.width, p.height), Math.max(p.width, p.height)];
    // The closest listed paper size (a custom size shows as the nearest one).
    const best = this.papers.reduce((a, b) =>
      Math.abs(b.width - short) + Math.abs(b.height - long) < Math.abs(a.width - short) + Math.abs(a.height - long) ? b : a,
    );
    this.paper.value = `${best.width}x${best.height}`;
    (p.width > p.height ? this.landscape : this.portrait).checked = true;
    for (const side of SIDES) {
      this.margins[side].value = String(Math.round((p[side] / this.unit) * 100) / 100);
      this.margins[side].removeAttribute("aria-invalid");
    }
    this.error.hidden = true;
    this.trigger?.setAttribute("aria-expanded", "true");
    // The paper menu (or whatever the app drew in its place) takes focus.
    const paper = this.paper.hidden || this.paper.getAttribute("aria-hidden") === "true" ? this.paper.nextElementSibling : this.paper;
    this.dialog.open(paper as HTMLElement | null);
  }

  destroy(): void {
    this.kit.dispose();
  }

  private row(label: string, control: HTMLElement): HTMLElement {
    const row = this.kit.el("div", "opendox-setup-row");
    const name = this.kit.el("span", "opendox-ui-label", "label");
    name.textContent = label;
    row.append(name, control);
    return row;
  }

  private save(message: string): void {
    const [short, long] = this.paper.value.split("x").map(Number);
    const landscape = this.landscape.checked;
    const m = Object.fromEntries(SIDES.map((side) => [side, Number(this.margins[side].value) * this.unit])) as Record<(typeof SIDES)[number], number>;
    try {
      this.view.setPageSetup({ width: landscape ? long : short, height: landscape ? short : long, ...m });
    } catch {
      this.error.textContent = message;
      this.error.hidden = false;
      for (const side of SIDES) this.margins[side].setAttribute("aria-invalid", "true");
      return;
    }
    this.dialog.close(false);
    this.view.focusEditor();
  }
}
