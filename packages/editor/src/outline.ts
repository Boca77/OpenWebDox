/**
 * The outline: one entry per title or heading, indented by level, the one holding the caret
 * marked. Clicking an entry moves the caret there. By default it floats left of the pages
 * where there's room (and stays in view while the pages scroll); give it a `host` to put it
 * in the app's own sidebar instead.
 */

import { stringsFor, type EditorLanguage, type EditorStrings } from "./strings.js";
import { Kit, originOf, type ComponentOptions } from "./ui.js";
import type { EditorView } from "./view.js";

export interface OutlineOptions extends ComponentOptions {
  /** The app's sidebar to fill (default: a column left of the pages, shown where there's room). */
  host?: HTMLElement;
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
}

const GAP = 24;

export class Outline {
  /** The outline's element: the host, or the floating column. */
  readonly element: HTMLElement;
  private readonly kit: Kit;
  private readonly list: HTMLOListElement;
  private readonly floating: boolean;
  private readonly emptyLabel: string;
  private shown = "";
  private frame = 0;

  constructor(
    private readonly view: EditorView,
    private readonly options: OutlineOptions = {},
  ) {
    this.kit = new Kit(options);
    const s: EditorStrings = stringsFor(options.language ?? "en", options.strings);
    this.floating = !options.host;
    this.element = options.host ?? this.kit.el("nav", "opendox-outline-float");
    this.element.classList.add("opendox-ui", "opendox-outline");
    if (this.floating) this.kit.name(this.element, "outline");
    const inner = this.floating ? this.kit.el("div", "opendox-outline-inner") : this.element;
    const title = this.kit.el("h2", "opendox-ui-section-label", "sectionLabel");
    title.textContent = s.outline;
    title.id = this.kit.idOf("outline-title") ?? `opendox-outline-${++uid}`;
    this.element.setAttribute("aria-labelledby", title.id);
    this.list = this.kit.el("ol", null);
    this.kit.name(this.list, "outline-list");
    inner.append(title, this.list);
    if (this.floating) {
      this.element.append(inner);
    }
    // Before the pages. An editor not yet in the page gets its outline at its first layout there.
    const attach = () => {
      if (this.floating && !this.element.parentNode) view.element.before(this.element);
    };
    attach();
    this.emptyLabel = s["outline.empty"];

    const refresh = () => this.refresh();
    this.kit.later(view.on("selection", refresh));
    this.kit.later(view.on("edit", refresh));
    this.kit.later(view.on("remote", refresh));
    if (this.floating) {
      this.kit.later(
        view.on("layout", () => {
          attach();
          this.schedule();
        }),
      );
      this.kit.listen(window, "resize", () => this.schedule());
    }
    this.refresh();
  }

  /** Brings the list up to date. Runs by itself on edits and caret moves. */
  refresh(): void {
    const headings = this.view.headings();
    const at = this.view.selection.focus;
    const current = headings.filter((h) => h.pos <= at).at(-1);
    const key = JSON.stringify([headings, current?.pos]);
    if (key !== this.shown) {
      this.shown = key;
      this.list.replaceChildren(
        ...headings.map((h) => {
          const li = document.createElement("li");
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = h.text.trim() || this.emptyLabel;
          b.style.paddingLeft = `${0.625 + Math.max(0, h.level - 1) * 0.75}rem`;
          if (h.level === 0) b.style.fontWeight = "600";
          b.setAttribute("aria-current", String(h === current));
          b.addEventListener("click", () => this.view.goTo(h.pos));
          li.append(b);
          return li;
        }),
      );
    }
    if (this.floating) this.schedule();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.kit.dispose();
    if (this.floating) this.element.remove();
    else {
      this.element.replaceChildren();
      this.element.classList.remove("opendox-ui", "opendox-outline");
    }
  }

  private schedule(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.place());
  }

  /** Left of the first page, as tall as the pages, when there are headings and room. */
  private place(): void {
    const pages = this.view.renderer.pages;
    const first = pages[0]?.getBoundingClientRect();
    const last = pages.at(-1)?.getBoundingClientRect();
    const el = this.element;
    el.hidden = false;
    const width = el.offsetWidth || 200;
    // Room is counted from the left of the editor's own area, not the window's, so an app's
    // sidebar beside it never hides the outline.
    const edge = Math.max(0, this.view.element.parentElement?.getBoundingClientRect().left ?? 0);
    const show = Boolean(first && last && this.list.children.length > 0 && first.left - edge - GAP * 2 >= width);
    el.hidden = !show;
    if (!show || !first || !last) return;
    const origin = originOf(el);
    el.style.left = `${first.left - GAP - width - origin.x}px`;
    el.style.top = `${first.top - origin.y}px`;
    el.style.height = `${last.bottom - first.top}px`;
  }
}

let uid = 0;
