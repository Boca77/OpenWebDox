/**
 * Pieces every ready-made component shares: icons, elements carrying the app's classes, menus
 * driven by arrow keys, the dialog, the toast, and placing things beside the pages.
 */

export const SVG_NS = "http://www.w3.org/2000/svg";

/** Sent on `document` when a panel docked at the window's side opens or closes. */
export const SIDE_PANEL_EVENT = "opendox-side-panel";

/** Where the window's free area ends on the right: its edge, or an open side panel's. */
export function rightEdge(): number {
  let edge = document.documentElement.clientWidth;
  for (const p of document.querySelectorAll<HTMLElement>(".opendox-image-panel:not([hidden])")) {
    edge = Math.min(edge, p.getBoundingClientRect().left);
  }
  return edge;
}

/*
 * Icon paths from Lucide (https://lucide.dev), ISC License, Copyright (c) Lucide Contributors
 * 2022; the footnote, spacing and table marks are drawn in the same style. 24 × 24, stroke 2.
 */
export const ICONS: Record<string, string> = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  bold: '<path d="M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"/>',
  italic: '<path d="M19 4h-9"/><path d="M14 20H5"/><path d="M15 4 9 20"/>',
  underline: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>',
  strike: '<path d="M16 4H9a3 3 0 0 0-2.83 4"/><path d="M14 12a4 4 0 0 1 0 8H6"/><path d="M4 12h16"/>',
  letter: '<path d="m5 20 7-16 7 16"/><path d="M7.6 14h8.8"/>',
  highlighter: '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  unlink: '<path d="m18.84 12.25 1.72-1.71a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="m5.17 11.75-1.71 1.71a5 5 0 0 0 7.07 7.07l1.71-1.71"/><path d="M8 2v3"/><path d="M2 8h3"/><path d="M16 19v3"/><path d="M19 16h3"/>',
  comment: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/>',
  "align-left": '<path d="M21 6H3"/><path d="M15 12H3"/><path d="M17 18H3"/>',
  "align-center": '<path d="M21 6H3"/><path d="M17 12H7"/><path d="M19 18H5"/>',
  "align-right": '<path d="M21 6H3"/><path d="M21 12H9"/><path d="M21 18H7"/>',
  "align-justify": '<path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/>',
  "list-bullet": '<path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/><path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/>',
  "list-number": '<path d="M10 6h11"/><path d="M10 12h11"/><path d="M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
  "list-check": '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  outdent: '<path d="M21 6H11"/><path d="M21 12H11"/><path d="M21 18H11"/><path d="m7 8-4 4 4 4"/>',
  indent: '<path d="M21 6H11"/><path d="M21 12H11"/><path d="M21 18H11"/><path d="m3 8 4 4-4 4"/>',
  spacing: '<path d="m3 7 3-3 3 3"/><path d="m3 17 3 3 3-3"/><path d="M6 4v16"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M12 3v18"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.09-3.09a2 2 0 0 0-2.82 0L6 21"/>',
  footnote: '<path d="m4 19 8-8"/><path d="m12 19-8-8"/><path d="M20 12h-4c0-1.5.44-2 1.5-2.5S20 8.33 20 7c0-.47-.17-.93-.48-1.29a2.1 2.1 0 0 0-2.62-.44c-.42.24-.74.61-.9 1.06"/>',
  margins: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M4 7h16"/><path d="M4 17h16"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  // A T with a plus, in the same style.
  "font-add": '<path d="M3 7V4h12v3"/><path d="M9 4v16"/><path d="M6 20h6"/><path d="M19 12v8"/><path d="M15 16h8"/>',
  "page-setup": '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><rect x="7" y="7" width="10" height="10" rx="1"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  pencil: '<path d="M21.17 6.81a2.82 2.82 0 0 0-3.99-3.99L3.84 16.17a2 2 0 0 0-.5.83l-1.32 4.35a.5.5 0 0 0 .62.62l4.35-1.32a2 2 0 0 0 .83-.5z"/>',
  "folder-open": '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  "file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  "circle-alert": '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  sliders: '<path d="M21 4h-7"/><path d="M10 4H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 20h-5"/><path d="M12 20H3"/><path d="M14 2v4"/><path d="M8 10v4"/><path d="M16 18v4"/>',
  rotate: '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  maximize: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
  "rows-above": '<rect x="3" y="12" width="18" height="9" rx="2"/><path d="M12 3v6"/><path d="M9 6h6"/>',
  "rows-below": '<rect x="3" y="3" width="18" height="9" rx="2"/><path d="M12 15v6"/><path d="M9 18h6"/>',
  "cols-left": '<rect x="12" y="3" width="9" height="18" rx="2"/><path d="M3 12h6"/><path d="M6 9v6"/>',
  "cols-right": '<rect x="3" y="3" width="9" height="18" rx="2"/><path d="M15 12h6"/><path d="M18 9v6"/>',
};

/**
 * Extra classes for the parts the ready-made components share, added to their own
 * `opendox-*` classes, so an app's stylesheet can make them look like the rest of its UI.
 * One set serves every component.
 */
export interface UiClasses {
  /** Icon buttons. */
  button?: string;
  /** The icon inside a button. */
  icon?: string;
  /** Menus (lists of menu items). */
  menu?: string;
  /** A menu's rows, and rows that act like them. */
  menuItem?: string;
  menuSeparator?: string;
  /** Popups that aren't menus (the link bubble). */
  popover?: string;
  /** A row of buttons under a form (Send, Cancel). */
  popoverActions?: string;
  /** Main buttons (Save, Send). */
  primary?: string;
  /** Other text buttons. */
  secondary?: string;
  /** Text fields, number fields and text areas. */
  field?: string;
  /** A checkbox row. */
  check?: string;
  /** A field's label text. */
  label?: string;
  /** The backdrop behind a dialog. */
  overlay?: string;
  /** A dialog box. */
  dialog?: string;
  dialogHeader?: string;
  dialogTitle?: string;
  dialogClose?: string;
  dialogFooter?: string;
  /** An error under a form. */
  error?: string;
  /** The short message at the bottom of the window. */
  toast?: string;
  /** A small heading over a list (Outline). */
  sectionLabel?: string;
  /** A person's initials on their colour. */
  avatar?: string;
}

/** Options every ready-made component takes. */
export interface ComponentOptions {
  /** Extra classes for shared parts. */
  classes?: UiClasses;
  /**
   * Gives the component's elements ids: `idPrefix` + their name (`comments`, `table-menu`…).
   * Leave it out for no ids, which lets one page hold several editors.
   */
  idPrefix?: string;
  /** Inject the default look (default true). Turn it off to style everything yourself. */
  theme?: boolean;
}

/** Elements, listeners and ids for one component; {@link dispose} undoes the listeners. */
export class Kit {
  private readonly cleanups: (() => void)[] = [];

  constructor(readonly options: ComponentOptions) {
    injectStyles(options.theme !== false);
  }

  get cls(): UiClasses {
    return this.options.classes ?? {};
  }

  listen<K extends keyof HTMLElementEventMap>(target: EventTarget, type: K | string, fn: (e: HTMLElementEventMap[K]) => void, options?: AddEventListenerOptions): void {
    const f = fn as EventListener;
    target.addEventListener(type, f, options);
    this.cleanups.push(() => target.removeEventListener(type, f, options));
  }

  /** Runs `fn` when the component goes. */
  later(fn: () => void): void {
    this.cleanups.push(fn);
  }

  dispose(): void {
    for (const c of this.cleanups.splice(0)) c();
  }

  /** Gives `el` the id `idPrefix + name` when the app asked for ids. */
  name<T extends Element>(el: T, name: string): T {
    if (this.options.idPrefix !== undefined) el.id = this.options.idPrefix + name;
    return el;
  }

  /** `#id` for `name`, or null without ids. */
  idOf(name: string): string | null {
    return this.options.idPrefix === undefined ? null : this.options.idPrefix + name;
  }

  el<K extends keyof HTMLElementTagNameMap>(tag: K, own: string | null, shared?: keyof UiClasses, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (own) e.classList.add(...classList(own));
    if (shared) e.classList.add(...classList(this.cls[shared]));
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  }

  icon(name: string, own = "opendox-icon"): SVGSVGElement {
    const svg = svgIcon(name);
    svg.classList.add(...classList(own), ...classList(this.cls.icon));
    return svg;
  }

  /** An icon button labelled for screen readers. */
  iconButton(label: string, icon: string, run?: () => void): HTMLButtonElement {
    const b = this.el("button", "opendox-ui-button", "button", { type: "button", "aria-label": label, title: label });
    b.append(this.icon(icon));
    if (run) this.listen(b, "click", run);
    return b;
  }

  /** A text button: `primary` for the main action, else secondary. */
  textButton(label: string, kind: "primary" | "secondary", run?: () => void, icon?: string): HTMLButtonElement {
    const b = this.el("button", `opendox-ui-${kind}`, kind, { type: "button" });
    if (icon) b.append(this.icon(icon));
    b.append(label);
    if (run) this.listen(b, "click", run);
    return b;
  }

  menuItem(label: string, icon?: string, role = "menuitem"): HTMLButtonElement {
    const b = this.el("button", "opendox-ui-menu-item", "menuItem", { type: "button", role });
    if (icon) b.append(this.icon(icon));
    const span = document.createElement("span");
    span.textContent = label;
    b.append(span);
    return b;
  }

  /** A labelled field: `<label><span>Label</span><input></label>`. */
  field(label: string, input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): HTMLLabelElement {
    const l = this.el("label", "opendox-ui-labelled");
    const span = this.el("span", "opendox-ui-label", "label");
    span.textContent = label;
    input.classList.add("opendox-ui-field", ...classList(this.cls.field));
    l.append(span, input);
    return l;
  }

  number(name: string, attrs: Record<string, string>): HTMLInputElement {
    const i = this.el("input", "opendox-ui-number", undefined, { type: "number", ...attrs });
    this.name(i, name);
    return i;
  }
}

/** A Lucide-style icon (24 × 24, stroke 2), hidden from screen readers. */
export function svgIcon(name: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "18");
  svg.setAttribute("height", "18");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.innerHTML = ICONS[name] ?? "";
  return svg;
}

export function classList(names: string | undefined): string[] {
  return names ? names.split(/\s+/).filter(Boolean) : [];
}

/** Puts values into a label's `{name}` slots. */
export function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => values[name] ?? slot);
}

/**
 * Slides a panel just opened sideways if it runs past the window's edge, as panels of buttons
 * late in the bar (or on a wrapped row) do. Uses `translate`, leaving `left`/`right` to CSS.
 */
export function keepInWindow(panel: HTMLElement): void {
  const GAP = 8;
  panel.style.translate = "";
  const r = panel.getBoundingClientRect();
  const over = r.right - (document.documentElement.clientWidth - GAP);
  // The left edge wins when the panel is wider than the window.
  const dx = Math.max(over > 0 ? -over : 0, GAP - r.left);
  if (dx !== 0 && (over > 0 || r.left < GAP)) panel.style.translate = `${dx}px 0`;
}

/**
 * Where an absolutely placed element's `left: 0; top: 0` is, in window coordinates, so it can
 * be put beside something measured with `getBoundingClientRect` inside any scrolling box.
 */
export function originOf(el: HTMLElement): { x: number; y: number } {
  const parent = el.offsetParent as HTMLElement | null;
  if (!parent || (parent === document.body && getComputedStyle(parent).position === "static")) {
    return { x: -window.scrollX, y: -window.scrollY };
  }
  const r = parent.getBoundingClientRect();
  return { x: r.left + parent.clientLeft - parent.scrollLeft, y: r.top + parent.clientTop - parent.scrollTop };
}

/**
 * Arrow keys, Home and End move through a menu's items (disabled ones skipped); Escape calls
 * `onEscape`.
 */
export function menuKeys(kit: Kit, menu: HTMLElement, itemSelector: string, onEscape: () => void): void {
  kit.listen(menu, "keydown", (e: KeyboardEvent) => {
    const items = [...menu.querySelectorAll<HTMLButtonElement>(itemSelector)].filter((b) => !b.disabled && !b.hidden);
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    let next: HTMLButtonElement | undefined;
    if (e.key === "ArrowDown") next = items[(i + 1) % items.length];
    else if (e.key === "ArrowUp") next = items[(i - 1 + items.length) % items.length];
    else if (e.key === "Home") next = items[0];
    else if (e.key === "End") next = items.at(-1);
    else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onEscape();
      return;
    } else return;
    e.preventDefault();
    next?.focus();
  });
}

/**
 * A modal dialog over the page. Escape, the backdrop or the close button closes it; the rest of
 * the page can't be reached meanwhile, and focus goes back to whatever opened it.
 */
export class Dialog {
  readonly overlay: HTMLElement;
  readonly box: HTMLElement;
  /** Where the dialog's content goes, between its header and footer. */
  readonly body: HTMLElement;
  readonly footer: HTMLElement;
  /** Runs after the dialog closes. */
  onClose?: () => void;
  private opener: HTMLElement | null = null;
  private readonly made: HTMLElement[] = [];

  constructor(
    private readonly kit: Kit,
    name: string,
    title: string,
    closeLabel: string,
    tag: "div" | "form" = "div",
  ) {
    this.overlay = kit.el("div", "opendox-ui-overlay", "overlay");
    this.overlay.hidden = true;
    kit.name(this.overlay, `${name}-overlay`);
    this.box = kit.el(tag, "opendox-ui-dialog", "dialog", { role: "dialog", "aria-modal": "true" });
    this.box.hidden = true;
    kit.name(this.box, name);
    const head = kit.el("div", "opendox-ui-dialog-header", "dialogHeader");
    const h = kit.el("h2", "opendox-ui-dialog-title", "dialogTitle");
    h.textContent = title;
    h.id = kit.idOf(`${name}-title`) ?? `opendox-${name}-${++uid}`;
    this.box.setAttribute("aria-labelledby", h.id);
    const x = kit.el("button", "opendox-ui-dialog-close", "dialogClose", { type: "button", "aria-label": closeLabel, title: closeLabel });
    x.append(kit.icon("x"));
    kit.listen(x, "click", () => this.close());
    head.append(h, x);
    this.body = kit.el("div", "opendox-ui-dialog-body");
    this.footer = kit.el("div", "opendox-ui-dialog-footer", "dialogFooter");
    this.box.append(head, this.body, this.footer);
    this.overlay.append(this.box);
    document.body.append(this.overlay);
    this.made.push(this.overlay);

    kit.listen(this.box, "keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        this.close();
      }
    });
    // Only a press that starts and ends on the backdrop closes: dragging a text selection out
    // of the box mustn't.
    let downOnBackdrop = false;
    kit.listen(this.overlay, "pointerdown", (e: PointerEvent) => {
      downOnBackdrop = e.target === this.overlay;
    });
    kit.listen(this.overlay, "click", (e: MouseEvent) => {
      if (downOnBackdrop && e.target === this.overlay) this.close();
      downOnBackdrop = false;
    });
    kit.later(() => {
      this.close(false);
      for (const el of this.made) el.remove();
    });
  }

  isOpen(): boolean {
    return !this.box.hidden;
  }

  open(focus?: HTMLElement | null): void {
    this.opener = document.activeElement as HTMLElement | null;
    this.overlay.hidden = false;
    this.box.hidden = false;
    for (const el of this.background()) el.inert = true;
    (focus ?? this.box.querySelector<HTMLElement>("[data-autofocus]") ?? this.box.querySelector<HTMLElement>("input, select, textarea, button"))?.focus();
  }

  close(refocus = true): void {
    if (this.box.hidden) return;
    this.box.hidden = true;
    this.overlay.hidden = true;
    for (const el of this.background()) el.inert = false;
    if (refocus) this.opener?.focus?.();
    this.onClose?.();
  }

  private background(): HTMLElement[] {
    return [...document.body.children].filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== this.overlay && el.tagName !== "SCRIPT",
    );
  }
}

let uid = 0;
let toastTimer = 0;

/** A short message at the bottom of the window for four seconds. */
export function toast(kit: Kit, message: string, tone: "success" | "danger" = "success"): void {
  document.querySelector(".opendox-ui-toast")?.remove();
  const el = kit.el("div", `opendox-ui-toast opendox-ui-toast-${tone}`, "toast", { role: tone === "danger" ? "alert" : "status" });
  el.dataset.tone = tone;
  el.append(kit.icon(tone === "danger" ? "circle-alert" : "circle-check"), message);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), 4000);
}

/** Collaborator colours: each keeps white text above 4.5:1. */
export const PERSON_COLORS = ["#0f766e", "#be185d", "#b45309", "#15803d", "#7e22ce", "#9f1239"];

/** A colour picked by a person's name, the same every time. */
export function colorOf(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
}

/** Initials: the first letters of the first two words. */
export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => [...w][0].toUpperCase())
      .join("") || "?"
  );
}

export function avatar(kit: Kit, name: string, color = colorOf(name)): HTMLElement {
  const a = kit.el("span", "opendox-ui-avatar", "avatar", { "aria-hidden": "true" });
  a.style.background = color;
  a.textContent = initials(name);
  return a;
}

const STYLE_ID = "opendox-ui-style";
const BASE_ID = "opendox-ui-base";

/**
 * Rules the components need to work, whatever the look: closed things stay closed, and the
 * dialog's backdrop covers the window.
 */
const BASE = `
.opendox-ui-overlay[hidden], .opendox-ui-dialog[hidden], .opendox-link-bubble[hidden],
.opendox-table-menu[hidden], .opendox-image-bar[hidden], .opendox-image-panel[hidden],
.opendox-ui-menu[hidden], .opendox-comments[hidden], .opendox-outline[hidden], .opendox-presence [hidden],
.opendox-comments [hidden], .opendox-image-panel [hidden] { display: none !important; }
.opendox-link-bubble, .opendox-table-menu, .opendox-image-bar { position: fixed; z-index: 40; }
.opendox-comments { position: absolute; z-index: 3; }
.opendox-comment { position: absolute; left: 0; right: 0; }
.opendox-comments.opendox-drawer { position: fixed; z-index: 30; }
.opendox-comments.opendox-drawer .opendox-comment { position: static; }
.opendox-outline-float { position: absolute; z-index: 3; }
.opendox-page-counter { position: fixed; z-index: 40; pointer-events: none; opacity: 0; transition: opacity 160ms cubic-bezier(0.2, 0, 0, 1); }
.opendox-page-counter.opendox-shown { opacity: 1; transition-duration: 60ms; }
@media (prefers-reduced-motion: reduce) { .opendox-page-counter { transition: none; } }
.opendox-ui-visually-hidden {
  position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
  clip-path: inset(50%); white-space: nowrap; border: 0;
}
`;

/*
 * The default look, at zero specificity (`:where`) so any app rule wins. Themed with the same
 * custom properties as the toolbar: --opendox-accent, --opendox-ui-font, --opendox-ui-surface,
 * --opendox-ui-text, --opendox-ui-muted, --opendox-ui-line, --opendox-ui-hover and
 * --opendox-ui-danger.
 */
const LOOK = `
:where(.opendox-ui, .opendox-ui *, .opendox-ui-overlay, .opendox-ui-overlay *, .opendox-ui-toast) { box-sizing: border-box; }
:where(.opendox-ui, .opendox-ui-overlay, .opendox-ui-toast) {
  font: 13px/1.4 var(--opendox-ui-font, system-ui); color: var(--opendox-ui-text, #2b2f36);
}
:where(.opendox-ui :focus-visible, .opendox-ui-overlay :focus-visible) { outline: 2px solid var(--opendox-accent, #2f5bd3); outline-offset: 1px; }
:where(.opendox-icon) { width: 18px; height: 18px; flex: none; }
:where(.opendox-ui-button) {
  display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0;
  color: inherit; background: none; border: 1px solid transparent; border-radius: 4px; cursor: pointer;
  transition: background-color 120ms cubic-bezier(0.2, 0, 0, 1);
}
:where(.opendox-ui-button:hover, .opendox-ui-button[aria-expanded="true"]) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-ui-button:disabled) { opacity: 0.45; cursor: not-allowed; background: none; }
:where(.opendox-ui-primary, .opendox-ui-secondary) {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 32px; padding: 0 12px;
  font: inherit; font-weight: 500; color: inherit; background: var(--opendox-ui-surface, #fff);
  border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 4px; cursor: pointer;
}
:where(.opendox-ui-secondary:hover) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-ui-primary) { color: #fff; background: var(--opendox-accent, #2f5bd3); border-color: transparent; }
:where(.opendox-ui-primary:hover) { background: color-mix(in srgb, var(--opendox-accent, #2f5bd3) 88%, #000); }
:where(.opendox-ui-secondary .opendox-icon, .opendox-ui-primary .opendox-icon) { width: 16px; height: 16px; }
:where(.opendox-ui-field) {
  width: 100%; min-height: 32px; padding: 4px 8px; font: inherit; color: inherit;
  background: var(--opendox-ui-surface, #fff); border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 4px;
}
:where(textarea.opendox-ui-field) { min-height: 64px; resize: vertical; }
:where(.opendox-ui-field[aria-invalid="true"]) { border-color: var(--opendox-ui-danger, #b42318); }
:where(.opendox-ui-labelled) { display: grid; gap: 4px; min-width: 0; }
:where(.opendox-ui-label) { font-size: 12px; font-weight: 500; color: var(--opendox-ui-muted, #5b6270); }
:where(.opendox-ui-number) { font-variant-numeric: tabular-nums; }
:where(.opendox-ui-check) { display: flex; align-items: center; gap: 8px; cursor: pointer; }
:where(.opendox-ui-menu) {
  min-width: 200px; margin: 0; padding: 4px; list-style: none; background: var(--opendox-ui-surface, #fff);
  border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 8px; box-shadow: 0 8px 24px rgb(30 41 59 / 0.14);
}
:where(.opendox-ui-menu-item) {
  display: flex; align-items: center; gap: 10px; width: 100%; min-height: 32px; padding: 6px 8px; font: inherit;
  color: inherit; text-align: left; white-space: nowrap; background: none; border: 0; border-radius: 4px; cursor: pointer;
}
:where(.opendox-ui-menu-item:hover, .opendox-ui-menu-item:focus-visible) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-ui-menu-item:disabled) { opacity: 0.45; cursor: not-allowed; background: none; }
:where(.opendox-ui-menu-item[aria-pressed="true"], .opendox-ui-menu-item[aria-checked="true"]) { color: var(--opendox-accent, #2f5bd3); font-weight: 500; }
:where(.opendox-ui-menu-item .opendox-tick) { margin-left: auto; visibility: hidden; }
:where(.opendox-ui-menu-item[aria-checked="true"] .opendox-tick) { visibility: visible; }
:where(.opendox-ui-danger) { color: var(--opendox-ui-danger, #b42318); }
:where(.opendox-ui-menu-sep) { height: 1px; margin: 4px 0; background: var(--opendox-ui-line, #d5d9e0); }
:where(.opendox-ui-actions) { display: flex; justify-content: flex-end; gap: 8px; margin-top: 8px; }
:where(.opendox-ui-avatar) {
  display: inline-flex; align-items: center; justify-content: center; flex: none; width: 24px; height: 24px;
  font-size: 10px; font-weight: 600; color: #fff; border-radius: 50%;
}

:where(.opendox-ui-overlay) {
  position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 16px;
  background: rgb(22 27 38 / 0.42);
}
:where(.opendox-ui-dialog) {
  width: min(440px, 100%); max-height: calc(100dvh - 32px); overflow: auto; padding: 20px;
  background: var(--opendox-ui-surface, #fff); border-radius: 10px; box-shadow: 0 20px 48px rgb(22 27 38 / 0.28);
}
:where(.opendox-ui-dialog-header) { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
:where(.opendox-ui-dialog-title) { flex: 1; margin: 0; font-size: 16px; font-weight: 600; }
:where(.opendox-ui-dialog-close) {
  display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0;
  color: inherit; background: none; border: 0; border-radius: 4px; cursor: pointer;
}
:where(.opendox-ui-dialog-close:hover) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-ui-dialog-body) { display: grid; gap: 16px; }
:where(.opendox-ui-dialog-body p, .opendox-ui-dialog-body ul) { margin: 0; }
:where(.opendox-ui-dialog-body ul) { padding-left: 20px; display: grid; gap: 6px; }
:where(.opendox-ui-dialog-footer) { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
:where(.opendox-ui-error) { margin: 12px 0 0; color: var(--opendox-ui-danger, #b42318); }

:where(.opendox-ui-toast) {
  position: fixed; z-index: 110; left: 50%; bottom: 24px; translate: -50% 0; display: flex; align-items: center; gap: 8px;
  max-width: min(560px, calc(100vw - 32px)); padding: 10px 14px; color: #fff; background: #23272f;
  border-radius: 8px; box-shadow: 0 8px 24px rgb(22 27 38 / 0.3);
}
:where(.opendox-ui-toast-danger .opendox-icon) { color: #ffb4ab; }
:where(.opendox-ui-toast-success .opendox-icon) { color: #9fe0b8; }

/* Comments */
:where(.opendox-comments) { width: 272px; }
:where(.opendox-comments.opendox-drawer) {
  right: 16px; bottom: 16px; display: grid; gap: 8px; max-height: 50dvh; overflow-y: auto; padding: 2px;
}
:where(.opendox-comment) {
  padding: 12px 14px; background: var(--opendox-ui-surface, #fff); border: 1px solid var(--opendox-ui-line, #d5d9e0);
  border-radius: 8px; box-shadow: 0 2px 6px rgb(30 41 59 / 0.08); cursor: pointer;
  transition: translate 160ms cubic-bezier(0.2, 0, 0, 1), border-color 120ms cubic-bezier(0.2, 0, 0, 1);
}
:where(.opendox-comment[aria-current="true"]) {
  border-color: var(--opendox-accent, #2f5bd3); box-shadow: 0 0 0 1px var(--opendox-accent, #2f5bd3), 0 8px 24px rgb(30 41 59 / 0.14); cursor: default;
}
:where(.opendox-comment header) { display: flex; align-items: center; gap: 8px; }
:where(.opendox-comment-who) { flex: 1; min-width: 0; overflow: hidden; font-weight: 600; text-overflow: ellipsis; white-space: nowrap; }
:where(.opendox-comment .opendox-ui-button) { width: 28px; height: 28px; }
:where(.opendox-comment .opendox-ui-button .opendox-icon) { width: 15px; height: 15px; }
:where(.opendox-comment time) { display: block; margin-top: 2px; font-size: 12px; color: var(--opendox-ui-muted, #5b6270); font-variant-numeric: tabular-nums; }
:where(.opendox-comment p) { margin: 8px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
:where(.opendox-comment-reply) { margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--opendox-ui-line, #d5d9e0); }
:where(.opendox-comment textarea) { margin-top: 12px; }
@media (prefers-reduced-motion: reduce) { :where(.opendox-comment) { transition: none; } }

/* Outline */
:where(.opendox-outline) { width: 200px; }
:where(.opendox-outline-inner) { position: sticky; top: var(--opendox-sticky-top, 16px); max-height: calc(100dvh - 32px); overflow: hidden auto; }
:where(.opendox-ui-section-label) {
  margin: 0 0 8px; padding: 0 10px; font-size: 12px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase;
  color: var(--opendox-ui-muted, #5b6270);
}
:where(.opendox-outline ol) { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
:where(.opendox-outline li button) {
  display: block; width: 100%; min-height: 32px; padding: 6px 10px; overflow: hidden; font: inherit; color: inherit;
  text-align: left; text-overflow: ellipsis; white-space: nowrap; background: none; border: 0; border-radius: 4px; cursor: pointer;
}
:where(.opendox-outline li button:hover) { background: var(--opendox-ui-hover, #eef1f6); }
:where(.opendox-outline li button[aria-current="true"]) {
  color: var(--opendox-accent, #2f5bd3); background: color-mix(in srgb, var(--opendox-accent, #2f5bd3) 10%, transparent);
}

/* Page counter beside the scrollbar */
:where(.opendox-page-counter) {
  padding: 4px 10px; border-radius: 6px; white-space: nowrap;
  font: 500 12px/16px var(--opendox-ui-font, system-ui), sans-serif; font-variant-numeric: tabular-nums;
  color: var(--opendox-ui-text, #1d2129); background: var(--opendox-ui-surface, #fff);
  border: 1px solid var(--opendox-ui-line, #d5d9e0); box-shadow: 0 4px 12px rgb(30 41 59 / 0.12);
}

/* Link bubble */
:where(.opendox-link-bubble) {
  display: flex; align-items: center; gap: 4px; max-width: min(420px, calc(100vw - 16px)); padding: 4px 4px 4px 12px;
  background: var(--opendox-ui-surface, #fff); border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 8px;
  box-shadow: 0 8px 24px rgb(30 41 59 / 0.14);
}
:where(.opendox-link-bubble a) { flex: 1; min-width: 0; overflow: hidden; color: var(--opendox-accent, #2f5bd3); text-overflow: ellipsis; white-space: nowrap; }

/* Image bar and panel */
:where(.opendox-image-bar) {
  display: flex; align-items: center; gap: 2px; padding: 4px; background: var(--opendox-ui-surface, #fff);
  border: 1px solid var(--opendox-ui-line, #d5d9e0); border-radius: 8px; box-shadow: 0 8px 24px rgb(30 41 59 / 0.14);
}
:where(.opendox-image-bar .opendox-ui-sep) { width: 1px; height: 20px; margin: 0 4px; background: var(--opendox-ui-line, #d5d9e0); }
:where(.opendox-wrap-trigger) { width: auto; gap: 2px; padding: 0 4px; }
:where(.opendox-anchor) { position: relative; }
:where(.opendox-image-bar .opendox-ui-menu) { position: absolute; top: calc(100% + 6px); left: 0; z-index: 1; }
:where(.opendox-wrap-icon) { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; }
:where(.opendox-wrap-icon .fill) { fill: currentColor; stroke: none; }
:where(.opendox-wrap-icon .soft) { opacity: 0.35; }
:where(.opendox-image-panel) {
  position: fixed; z-index: 35; top: var(--opendox-panel-top, 0px); right: 0; bottom: 0; width: 320px; overflow-y: auto;
  padding: 16px; background: var(--opendox-ui-surface, #fff); border-left: 1px solid var(--opendox-ui-line, #d5d9e0);
  box-shadow: -8px 0 24px rgb(30 41 59 / 0.08);
}
:where(.opendox-image-panel header) { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
:where(.opendox-image-panel h2) { margin: 0; font-size: 15px; font-weight: 600; }
:where(.opendox-image-panel details) { border-top: 1px solid var(--opendox-ui-line, #d5d9e0); }
:where(.opendox-image-panel summary) { padding: 10px 0; font-weight: 600; cursor: pointer; }
:where(.opendox-panel-section) { display: grid; gap: 10px; padding: 0 0 14px; }
:where(.opendox-panel-row) { display: flex; align-items: end; gap: 8px; }
:where(.opendox-panel-row > label) { flex: 1; }
:where(.opendox-panel-unit) { padding-bottom: 7px; color: var(--opendox-ui-muted, #5b6270); }
:where(.opendox-panel-section.opendox-off) { opacity: 0.5; }
:where(.opendox-slider) { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; }
:where(.opendox-slider input) { grid-column: 1 / -1; accent-color: var(--opendox-accent, #2f5bd3); }
:where(.opendox-slider output) { font-variant-numeric: tabular-nums; color: var(--opendox-ui-muted, #5b6270); }
:where(.opendox-swatch) { width: 18px; height: 18px; border-radius: 4px; border: 1px solid rgb(43 47 54 / 0.2); flex: none; }
:where(.opendox-swatch-none) { background: linear-gradient(135deg, #f59e0b, #10b981 55%, #3b82f6); }
:where(.opendox-swatch-grayscale) { background: linear-gradient(135deg, #e5e7eb, #4b5563); }
:where(.opendox-swatch-sepia) { background: linear-gradient(135deg, #f3e3c3, #8a6a3d); }
:where(.opendox-swatch-negative) { background: linear-gradient(135deg, #1e3a8a, #fbbf24); }
:where(.opendox-panel-empty) { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 48px 16px; color: var(--opendox-ui-muted, #5b6270); font-size: 13px; text-align: center; }
:where(.opendox-panel-empty p) { margin: 0; }

/* Page setup */
:where(.opendox-setup-row) { display: grid; grid-template-columns: 120px 1fr; align-items: start; gap: 12px; }
:where(.opendox-setup-row > :first-child) { padding-top: 7px; font-weight: 500; }
:where(.opendox-orientation) { display: flex; gap: 16px; }
:where(.opendox-orientation label) { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; cursor: pointer; }
:where(.opendox-margins) { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

/* Presence */
:where(.opendox-presence) { display: flex; align-items: center; gap: 8px; margin-left: auto; }
:where(.opendox-presence ul) { display: flex; margin: 0; padding: 0; list-style: none; }
:where(.opendox-presence li + li) { margin-left: -6px; }
:where(.opendox-presence .opendox-ui-avatar) { box-shadow: 0 0 0 2px var(--opendox-ui-surface, #fff); }
:where(.opendox-sync) { font-size: 12px; color: var(--opendox-ui-muted, #5b6270); }
:where(.opendox-saved) { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; color: var(--opendox-ui-muted, #5b6270); }
:where(.opendox-saved .opendox-icon) { width: 14px; height: 14px; }
:where(.opendox-saved[data-state="failed"]) { color: var(--opendox-ui-danger, #b42318); }

@media (pointer: coarse) {
  :where(.opendox-ui-button, .opendox-ui-dialog-close) { width: 44px; height: 44px; }
  :where(.opendox-ui-menu-item, .opendox-ui-primary, .opendox-ui-secondary, .opendox-ui-field) { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) {
  :where(.opendox-ui-button) { transition: none; }
}
`;

function injectStyles(look: boolean): void {
  if (!document.getElementById(BASE_ID)) {
    const style = document.createElement("style");
    style.id = BASE_ID;
    style.textContent = BASE;
    document.head.append(style);
  }
  if (look && !document.getElementById(STYLE_ID)) {
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = LOOK;
    document.head.append(style);
  }
}
