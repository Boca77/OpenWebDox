/**
 * Comments beside the pages, as in Google Docs: one card per open comment at the height of its
 * text (pushed down so cards never overlap), the open one ringed and its text highlighted more
 * strongly. Ctrl+Alt+M or the toolbar's Comment button comments the selection (or the word at
 * the caret). Where there's no room beside the page the cards stack in a drawer at the bottom
 * right instead. Cards are updated in place, so a reply being typed survives others' edits.
 */

import { stringsFor, say, type EditorLanguage, type EditorStrings } from "./strings.js";
import { avatar, Kit, originOf, rightEdge, SIDE_PANEL_EVENT, type ComponentOptions } from "./ui.js";
import type { Comment, EditorView } from "./view.js";

/** What comments need from the engine beyond the view. */
export interface CommentsEngine {
  caret_rect(pos: number, upstream: boolean): Float32Array | undefined;
  word_range(pos: number): Uint32Array;
}

export interface CommentsOptions extends ComponentOptions {
  /** Who is commenting: a name, or a function asked each time (default: "You"). */
  author?: string | (() => string);
  /** A person's avatar colour (default: one picked by their name). */
  colorOf?: (name: string) => string | undefined;
  /** Where the column goes (default: just after the pages' container). */
  host?: HTMLElement;
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
  /** Language for dates (default: the page's `lang`). */
  locale?: string;
  /** How a comment's time reads (default: "Today 14:30", else the date and time). */
  formatTime?: (ms: number) => string;
}

const GAP = 16;
/** How far a card may reach over the page (into its margin, never its text at 1 in margins). */
const MAX_OVERLAP = 48;

export class Comments {
  /** The column of cards. */
  readonly element: HTMLElement;
  private readonly kit: Kit;
  private readonly s: EditorStrings;
  private readonly cards = new Map<string, HTMLElement>();
  private active: string | null = null;
  private draft: { card: HTMLElement; anchor: number; focus: number } | null = null;
  private readonly request = () => this.start();
  private frame = 0;

  constructor(
    private readonly view: EditorView,
    private readonly engine: CommentsEngine,
    private readonly options: CommentsOptions = {},
  ) {
    this.kit = new Kit(options);
    this.s = stringsFor(options.language ?? "en", options.strings);
    this.element = this.kit.el("aside", "opendox-ui opendox-comments", undefined, { "aria-label": this.s.comments });
    this.kit.name(this.element, "comments");
    if (options.host) options.host.append(this.element);
    // Beside the pages. An editor not yet in the page gets its column at its first layout there.
    const attach = () => {
      if (!options.host && !this.element.parentNode) view.element.after(this.element);
    };
    attach();

    if (!view.onCommentRequest) view.onCommentRequest = this.request;
    const refresh = () => this.refresh();
    this.kit.later(view.on("selection", refresh));
    this.kit.later(view.on("edit", refresh));
    this.kit.later(view.on("remote", refresh));
    this.kit.later(
      view.on("layout", () => {
        attach();
        this.schedule();
      }),
    );
    this.kit.listen(window, "resize", () => this.schedule());
    // The pages may move aside for a docked panel, which the cards then keep clear of.
    this.kit.listen(document, SIDE_PANEL_EVENT, () => this.schedule());
    this.refresh();
  }

  /** Opens a new-comment card for the selection, or the word at the caret (what Ctrl+Alt+M does). */
  start(): void {
    if (this.view.readOnly || this.draft) return;
    let { anchor, focus } = this.view.selection;
    if (anchor === focus) {
      [anchor, focus] = this.engine.word_range(focus);
      if (anchor === focus) return;
    }
    const card = this.kit.el("article", "opendox-comment", undefined, { "aria-current": "true" });
    const area = this.kit.el("textarea", "opendox-ui-field", "field", { "aria-label": this.s["comment.new"] });
    const cancel = () => {
      card.remove();
      this.draft = null;
      this.view.focusEditor();
      this.update();
    };
    const save = () => {
      const text = area.value.trim();
      if (!text) return;
      this.view.goTo(focus);
      // The view comments its own selection: set it to the range being commented.
      this.view.setSelection(anchor, focus);
      const id = this.view.addComment(this.author(), text);
      card.remove();
      this.draft = null;
      this.active = id;
      this.update();
    };
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        save();
      }
      if (e.key === "Escape") cancel();
    });
    const row = this.kit.el("div", "opendox-ui-actions", "popoverActions");
    row.append(this.button(this.s.cancel, "secondary", cancel), this.button(this.s["comment.send"], "primary", save));
    card.append(area, row);
    this.element.append(card);
    this.draft = { card, anchor, focus };
    this.update();
    area.focus();
  }

  /** Brings the cards up to date. Runs by itself on edits, caret moves and layout. */
  refresh(): void {
    // The caret's comment opens its card, as clicking commented text does in Google Docs;
    // moving out of it closes the card.
    const here = this.view.commentAtCaret();
    if (here !== this.active) this.activate(here, false);
    else this.update();
  }

  destroy(): void {
    cancelAnimationFrame(this.frame);
    this.kit.dispose();
    if (this.view.onCommentRequest === this.request) this.view.onCommentRequest = undefined;
    this.element.remove();
  }

  private author(): string {
    const a = this.options.author;
    return (typeof a === "function" ? a() : a) || this.s["me.default"];
  }

  private schedule(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.update());
  }

  private button(label: string, kind: "primary" | "secondary", run: () => void): HTMLButtonElement {
    const b = this.kit.textButton(label, kind);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      run();
    });
    return b;
  }

  private iconButton(label: string, icon: string, run: () => void): HTMLButtonElement {
    const b = this.kit.iconButton(label, icon);
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      run();
    });
    return b;
  }

  private activate(id: string | null, moveCaret: boolean): void {
    if (this.active === id) return;
    this.active = id;
    this.view.setActiveComment(id);
    if (id && moveCaret) {
      const c = this.view.comments().find((c) => c.id === id);
      if (c) this.view.goTo(c.start);
    }
    this.update();
  }

  private time(ms: number): string {
    // Comments from a Word file may have no date.
    if (!(ms > 0)) return "";
    if (this.options.formatTime) return this.options.formatTime(ms);
    const locale = this.options.locale ?? (document.documentElement.lang || undefined);
    const when = new Date(ms);
    const clock = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(when);
    if (when.toDateString() === new Date().toDateString()) return say(this.s, "comment.today", { time: clock });
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(when);
  }

  /** The reply box at the bottom of the open card. */
  private replyBox(id: string): HTMLElement {
    const box = this.kit.el("div", "opendox-comment-reply-box");
    const area = this.kit.el("textarea", "opendox-ui-field", "field", { "aria-label": this.s["comment.reply"] });
    const send = () => {
      const text = area.value.trim();
      if (!text) return;
      this.view.replyToComment(id, this.author(), text);
      area.value = "";
    };
    area.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        send();
      }
      if (e.key === "Escape") this.activate(null, false);
    });
    const row = this.kit.el("div", "opendox-ui-actions", "popoverActions");
    row.append(this.button(this.s["comment.reply"], "primary", send));
    box.append(area, row);
    return box;
  }

  private makeCard(id: string): HTMLElement {
    const card = this.kit.el("article", "opendox-comment");
    card.dataset.id = id;
    card.addEventListener("click", () => this.activate(id, true));
    this.cards.set(id, card);
    this.element.append(card);
    return card;
  }

  /** Fills a card's text, keeping its reply box (and whatever is typed in it). */
  private fill(card: HTMLElement, c: Comment): void {
    const key = JSON.stringify([c.author, c.text, c.created, c.replies, c.start === c.end, this.active === c.id]);
    if (card.dataset.key === key) return;
    card.dataset.key = key;
    const reply = card.querySelector(".opendox-comment-reply-box");
    card.replaceChildren();
    const head = document.createElement("header");
    const who = this.kit.el("span", "opendox-comment-who");
    who.textContent = c.author || this.s["comment.someone"];
    head.append(
      avatar(this.kit, who.textContent, this.options.colorOf?.(who.textContent)),
      who,
      this.iconButton(this.s["comment.resolve"], "check", () => {
        this.view.resolveComment(c.id);
        if (this.active === c.id) this.activate(null, false);
      }),
      this.iconButton(this.s.delete, "trash", () => this.view.deleteComment(c.id)),
    );
    const when = document.createElement("time");
    when.textContent = this.time(c.created);
    if (c.created > 0) when.dateTime = new Date(c.created).toISOString();
    const text = document.createElement("p");
    text.textContent = c.start === c.end ? `${c.text}\n${this.s["comment.textDeleted"]}` : c.text;
    card.append(head, when, text);
    for (const r of c.replies) {
      const div = this.kit.el("div", "opendox-comment-reply");
      const name = document.createElement("strong");
      name.textContent = r.author;
      const t = document.createElement("time");
      t.textContent = this.time(r.created);
      const p = document.createElement("p");
      p.textContent = r.text;
      div.append(name, t, p);
      card.append(div);
    }
    card.setAttribute("aria-current", String(this.active === c.id));
    if (this.active === c.id) card.append(reply ?? this.replyBox(c.id));
  }

  /** The top of a position's line, in window coordinates. */
  private yOf(pos: number): number {
    const r = this.engine.caret_rect(pos, false);
    const page = r && this.view.renderer.pages[r[0]];
    if (!r || !page) return 0;
    return page.getBoundingClientRect().top + r[2] * this.view.renderer.cssPerPt;
  }

  private update(): void {
    const comments = this.view.comments().filter((c) => !c.resolved);
    const seen = new Set<string>();
    const placed: [HTMLElement, number][] = [];
    for (const c of comments) {
      seen.add(c.id);
      const card = this.cards.get(c.id) ?? this.makeCard(c.id);
      this.fill(card, c);
      placed.push([card, this.yOf(c.start)]);
    }
    for (const [id, card] of this.cards) {
      if (!seen.has(id)) {
        card.remove();
        this.cards.delete(id);
      }
    }
    if (this.draft) placed.push([this.draft.card, this.yOf(Math.min(this.draft.anchor, this.draft.focus))]);
    const column = this.element;
    column.hidden = placed.length === 0;
    if (placed.length === 0) return;

    // Beside the first page when there's room, else a drawer at the bottom right.
    const first = this.view.renderer.pages[0];
    const page = first?.getBoundingClientRect();
    const width = column.offsetWidth || 272;
    // Beside the page, kept inside the window; it may cover a little of the page's blank margin.
    const edge = rightEdge();
    const left = page ? Math.min(page.right + GAP, edge - width - GAP) : 0;
    const room = page ? left >= page.right - MAX_OVERLAP : false;
    column.classList.toggle("opendox-drawer", !room);
    if (!room || !page) {
      column.style.left = "";
      column.style.top = "";
      // Clear of a docked side panel.
      column.style.right = `${document.documentElement.clientWidth - edge + GAP}px`;
      for (const [card] of placed) card.style.translate = "";
      // In the order of their text.
      placed.sort((a, b) => a[1] - b[1]);
      for (const [card] of placed) column.append(card);
      return;
    }
    const origin = originOf(column);
    column.style.right = "";
    column.style.left = `${left - origin.x}px`;
    column.style.top = `${page.top - origin.y}px`;
    placed.sort((a, b) => a[1] - b[1]);
    let bottom = 0;
    for (const [card, y] of placed) {
      const top = Math.max(y - page.top, bottom + 8);
      card.style.translate = `0 ${top}px`;
      bottom = top + card.offsetHeight;
    }
  }
}
