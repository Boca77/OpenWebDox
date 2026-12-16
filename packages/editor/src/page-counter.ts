/**
 * While the pages scroll, a label beside the scrollbar's thumb says which page is in view
 * ("3 of 12"), as in Google Docs. It fades out a moment after scrolling stops.
 */

import { say, stringsFor, type EditorLanguage, type EditorStrings } from "./strings.js";
import { Kit, type ComponentOptions } from "./ui.js";
import { scrollerOf, type EditorView } from "./view.js";

export interface PageCounterOptions extends ComponentOptions {
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
  /** How long it stays after scrolling stops, in ms (default 1000). */
  linger?: number;
}

/** Room between the label and the scrollbar, in CSS px. */
const GAP = 8;

export class PageCounter {
  readonly element: HTMLElement;
  private readonly kit: Kit;
  private readonly strings: Partial<EditorStrings>;
  private hideTimer = 0;
  private frame = 0;

  constructor(
    private readonly view: EditorView,
    private readonly options: PageCounterOptions = {},
  ) {
    const kit = (this.kit = new Kit(options));
    this.strings = stringsFor(options.language ?? "en", options.strings);
    // Screen readers have the document's own copy with its pages; this is for the eye.
    this.element = kit.el("div", "opendox-ui opendox-page-counter", undefined, { "aria-hidden": "true" });
    kit.name(this.element, "page-counter");
    document.body.append(this.element);
    kit.listen(document, "scroll", (e: Event) => this.onScroll(e), { capture: true, passive: true });
    kit.later(() => {
      clearTimeout(this.hideTimer);
      cancelAnimationFrame(this.frame);
    });
  }

  private onScroll(e: Event): void {
    const scroller = scrollerOf(this.view.element);
    const whole = scroller === document.scrollingElement;
    // Only the pages' own scrolling, not a menu's or a panel's.
    if (whole ? e.target !== document && e.target !== scroller : e.target !== scroller) return;
    if (!this.frame) this.frame = requestAnimationFrame(() => this.show(scroller, whole));
  }

  private show(scroller: HTMLElement, whole: boolean): void {
    this.frame = 0;
    const pages = this.view.renderer.pages;
    if (pages.length < 2) return;
    // The track the scrollbar runs in, and the middle of what's seen.
    const box = whole ? { top: 0, height: innerHeight, right: document.documentElement.clientWidth } : scrollerBox(scroller);
    const middle = box.top + box.height / 2;
    let current = 0;
    let best = Infinity;
    pages.forEach((p, i) => {
      const r = p.getBoundingClientRect();
      const d = middle < r.top ? r.top - middle : middle > r.bottom ? middle - r.bottom : 0;
      if (d < best) {
        best = d;
        current = i;
      }
    });
    this.element.textContent = say(this.strings, "pages.counter", { page: String(current + 1), pages: String(pages.length) });
    // Beside the thumb: where the scrolled position sits along the track.
    const share = (scroller.scrollTop + scroller.clientHeight / 2) / scroller.scrollHeight;
    const h = this.element.offsetHeight;
    const y = Math.min(Math.max(box.top + share * box.height - h / 2, box.top + GAP), box.top + box.height - h - GAP);
    this.element.style.top = `${y}px`;
    this.element.style.right = `${innerWidth - box.right + GAP}px`;
    this.element.classList.add("opendox-shown");
    clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => this.element.classList.remove("opendox-shown"), this.options.linger ?? 1000);
  }

  destroy(): void {
    this.kit.dispose();
    this.element.remove();
  }
}

/** An element scroller's track: its box, up to where its scrollbar starts. */
function scrollerBox(el: HTMLElement): { top: number; height: number; right: number } {
  const r = el.getBoundingClientRect();
  return { top: r.top + el.clientTop, height: el.clientHeight, right: r.left + el.clientLeft + el.clientWidth };
}
