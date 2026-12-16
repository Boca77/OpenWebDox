/**
 * With the caret in a link, a bubble under it shows where the link goes, with Edit (the
 * toolbar's link editor, as Ctrl+K opens it) and Remove.
 */

import { stringsFor, type EditorLanguage, type EditorStrings } from "./strings.js";
import { Kit, type ComponentOptions } from "./ui.js";
import type { EditorView } from "./view.js";

/** What the bubble needs from the engine beyond the view. */
export interface LinkBubbleEngine {
  caret_rect(pos: number, upstream: boolean): Float32Array | undefined;
}

export interface LinkBubbleOptions extends ComponentOptions {
  /** Opens the app's link editor (the toolbar's: `() => toolbar.openLinkEditor()`). Without it there's no Edit button. */
  onEdit?: () => void;
  /** Whether the link editor is open now; the bubble hides meanwhile. */
  editing?: () => boolean;
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
}

export class LinkBubble {
  readonly element: HTMLElement;
  private readonly kit: Kit;
  private readonly link: HTMLAnchorElement;

  constructor(
    private readonly view: EditorView,
    private readonly engine: LinkBubbleEngine,
    private readonly options: LinkBubbleOptions = {},
  ) {
    const kit = (this.kit = new Kit(options));
    const s = stringsFor(options.language ?? "en", options.strings);
    this.element = kit.el("div", "opendox-ui opendox-link-bubble", "popover", { role: "dialog", "aria-label": s.link });
    kit.name(this.element, "link-bubble");
    this.element.hidden = true;
    this.link = kit.el("a", null, undefined, { target: "_blank", rel: "noopener noreferrer" });
    kit.name(this.link, "bubble-url");
    this.element.append(this.link);
    if (options.onEdit) {
      const edit = kit.iconButton(s.edit, "pencil", () => options.onEdit?.());
      kit.name(edit, "bubble-edit");
      this.element.append(edit);
    }
    const remove = kit.iconButton(s["link.remove"], "unlink", () => {
      view.selectLink();
      view.setLink("");
      view.focusEditor();
    });
    kit.name(remove, "bubble-remove");
    this.element.append(remove);
    document.body.append(this.element);

    // Its buttons keep the caret (and the bubble) where they are.
    kit.listen(this.element, "pointerdown", (e: PointerEvent) => {
      if ((e.target as Element).closest("button")) e.preventDefault();
    });
    const refresh = () => this.refresh();
    kit.later(view.on("selection", refresh));
    kit.later(view.on("edit", refresh));
    kit.later(view.on("layout", refresh));
    kit.listen(document, "scroll", refresh, { capture: true, passive: true });
    kit.listen(window, "resize", refresh);
    this.refresh();
  }

  /** Shows, moves or hides the bubble. Runs by itself on caret moves, edits and scrolling. */
  refresh(): void {
    const view = this.view;
    const state = view.formatState();
    const { anchor, focus } = view.selection;
    const show = Boolean(state.link) && anchor === focus && !this.options.editing?.();
    this.element.hidden = !show;
    if (!show || !state.link) return;
    this.link.textContent = state.link;
    // Only where it's safe to go; anything else (a script) shows but goes nowhere.
    const target = view.linkTarget(state.link);
    if (target) this.link.href = target;
    else this.link.removeAttribute("href");
    // Under the caret's line.
    const r = this.engine.caret_rect(focus, false);
    const page = r && view.renderer.pages[r[0]];
    if (!r || !page) {
      this.element.hidden = true;
      return;
    }
    const box = page.getBoundingClientRect();
    const k = view.renderer.cssPerPt;
    const width = this.element.offsetWidth;
    this.element.style.left = `${Math.max(8, Math.min(box.left + r[1] * k, innerWidth - width - 8))}px`;
    this.element.style.top = `${box.top + r[3] * k + 6}px`;
  }

  destroy(): void {
    this.kit.dispose();
    this.element.remove();
  }
}
