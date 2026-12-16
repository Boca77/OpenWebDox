/**
 * Picture tools, as in Google Docs: a bar under the selected picture (text wrapping, options,
 * delete) and the Image options panel at the side (size and rotation, wrapping, position,
 * recolouring, brightness, contrast and transparency, alt text).
 */

import { stringsFor, say, type EditorLanguage, type EditorStringKey, type EditorStrings } from "./strings.js";
import { Kit, menuKeys, SIDE_PANEL_EVENT, SVG_NS, type ComponentOptions } from "./ui.js";
import type { Recolor, WrapMode } from "./images.js";
import type { EditorView } from "./view.js";

export interface ImageToolsOptions extends ComponentOptions {
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
  /** Where the panel's top edge goes, in window pixels (default: under the toolbar, or 0). */
  panelTop?: () => number;
  /** Size and position in inches or centimetres (default: centimetres in Macedonian, else inches). */
  units?: "in" | "cm";
}

const PT_PER = { in: 72, cm: 72 / 2.54 } as const;
const WRAPS: WrapMode[] = ["inline", "wrap", "break", "behind", "front"];
const RECOLORS: Recolor[] = ["none", "grayscale", "sepia", "negative"];

/** 20 × 20 marks: the picture as a filled box, text as lines, arranged as each mode lays out. */
const WRAP_ICONS: Record<WrapMode, string> = {
  inline: '<path d="M3 4h14M3 16h14"/><rect x="3" y="7.5" width="5" height="5" class="fill"/><path d="M10 12h7"/>',
  wrap: '<rect x="3" y="6" width="6" height="8" class="fill"/><path d="M12 6h5M12 10h5M12 14h5M3 3h14M3 17h14"/>',
  break: '<path d="M3 3h14M3 17h14"/><rect x="6" y="6" width="8" height="8" class="fill"/>',
  behind: '<rect x="5" y="4" width="10" height="12" class="fill soft"/><path d="M3 6h14M3 10h14M3 14h14"/>',
  front: '<path d="M3 6h14M3 10h14M3 14h14"/><rect x="5" y="4" width="10" height="12" class="fill"/>',
};

function wrapIcon(mode: WrapMode): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("opendox-wrap-icon");
  svg.innerHTML = WRAP_ICONS[mode];
  return svg;
}

export class ImageTools {
  /** The bar under the selected picture. */
  readonly bar: HTMLElement;
  /** The Image options panel. */
  readonly panel: HTMLElement;
  private readonly kit: Kit;
  private readonly s: EditorStrings;
  /** Size and position fields are in these units. */
  private readonly units: "in" | "cm";
  private readonly menu: HTMLElement;
  private readonly trigger: HTMLButtonElement;
  private readonly options: HTMLButtonElement;
  private readonly wrapItems: HTMLButtonElement[] = [];
  private readonly wrapChoices: HTMLButtonElement[] = [];
  private readonly recolorChoices: HTMLButtonElement[] = [];
  private readonly f: Record<string, HTMLInputElement | HTMLTextAreaElement> = {};
  private readonly outs: Record<string, HTMLOutputElement> = {};
  private readonly empty: HTMLElement;
  private readonly body: HTMLElement;
  private readonly position: HTMLElement;
  private aspect = 1;

  constructor(
    private readonly view: EditorView,
    private readonly opts: ImageToolsOptions = {},
  ) {
    const kit = (this.kit = new Kit(opts));
    const s = (this.s = stringsFor(opts.language ?? "en", opts.strings));
    const units = (this.units = opts.units ?? (opts.language === "mk" ? "cm" : "in"));
    const unit = PT_PER[units];
    const step = units === "cm" ? "0.01" : "0.05";

    // ── The bar ──
    this.bar = kit.el("div", "opendox-ui opendox-image-bar", undefined, { role: "toolbar", "aria-label": s.image });
    kit.name(this.bar, "image-bar");
    this.bar.hidden = true;
    const anchor = kit.el("div", "opendox-anchor");
    this.trigger = kit.el("button", "opendox-ui-button opendox-wrap-trigger", "button", { type: "button", "aria-haspopup": "menu", "aria-expanded": "false" });
    kit.name(this.trigger, "wrap-trigger");
    const current = kit.el("span", "opendox-wrap-current");
    this.trigger.append(current, kit.icon("chevron-down", "opendox-icon opendox-chevron"));
    this.menu = kit.el("ul", "opendox-ui-menu", "menu", { role: "menu", "aria-label": s["image.wrap"] });
    kit.name(this.menu, "wrap-menu");
    if (this.menu.id) this.trigger.setAttribute("aria-controls", this.menu.id);
    this.menu.hidden = true;
    for (const mode of WRAPS) {
      const li = kit.el("li", null, undefined, { role: "none" });
      const b = kit.el("button", "opendox-ui-menu-item", "menuItem", { type: "button", role: "menuitemradio", "aria-checked": "false" });
      b.dataset.mode = mode;
      const label = document.createElement("span");
      label.textContent = s[`wrap.${mode}` as EditorStringKey];
      b.append(wrapIcon(mode), label, kit.icon("check", "opendox-icon opendox-tick"));
      li.append(b);
      this.menu.append(li);
      this.wrapItems.push(b);
    }
    anchor.append(this.trigger, this.menu);
    const sep = kit.el("span", "opendox-ui-sep", undefined, { "aria-hidden": "true" });
    this.options = kit.iconButton(s["image.options"], "sliders", () => this.openPanel());
    kit.name(this.options, "image-options");
    this.options.setAttribute("aria-expanded", "false");
    const del = kit.iconButton(s.delete, "trash", () => {
      view.deleteImage();
      view.focusEditor();
    });
    kit.name(del, "image-delete");
    this.bar.append(anchor, sep, this.options, del);
    document.body.append(this.bar);

    // Bar clicks keep the picture selected and the editor focused.
    kit.listen(this.bar, "pointerdown", (e: PointerEvent) => {
      if ((e.target as Element).closest("button")) e.preventDefault();
    });
    kit.listen(this.trigger, "click", () => (this.menu.hidden ? this.openMenu() : this.closeMenu()));
    kit.listen(this.menu, "click", (e: MouseEvent) => {
      const b = (e.target as Element).closest<HTMLButtonElement>("button");
      if (!b) return;
      this.closeMenu();
      view.setImageWrap(b.dataset.mode as WrapMode);
      view.focusEditor();
    });
    menuKeys(kit, this.menu, "[role=menuitemradio]", () => {
      this.closeMenu();
      this.trigger.focus();
    });
    kit.listen(document, "pointerdown", (e: PointerEvent) => {
      const t = e.target as Node;
      if (!this.menu.hidden && !this.menu.contains(t) && !this.trigger.contains(t)) this.closeMenu();
    });

    // ── The panel ──
    this.panel = kit.el("aside", "opendox-ui opendox-image-panel", undefined, { "aria-label": s["image.options"] });
    kit.name(this.panel, "image-panel");
    if (this.panel.id) this.options.setAttribute("aria-controls", this.panel.id);
    this.panel.hidden = true;
    const head = document.createElement("header");
    const h = document.createElement("h2");
    h.textContent = s["image.options"];
    const close = kit.el("button", "opendox-ui-dialog-close", "dialogClose", { type: "button", "aria-label": s.close, title: s.close });
    close.append(kit.icon("x"));
    kit.name(close, "panel-close");
    kit.listen(close, "click", () => this.closePanel());
    head.append(h, close);
    this.empty = kit.el("div", "opendox-panel-empty");
    const pick = document.createElement("p");
    pick.textContent = s["image.pick"];
    this.empty.append(kit.icon("image"), pick);
    kit.name(this.empty, "panel-empty");
    this.body = kit.el("div", "opendox-panel-body");
    kit.name(this.body, "panel-body");
    this.panel.append(head, this.empty, this.body);
    document.body.append(this.panel);
    kit.listen(this.panel, "keydown", (e: KeyboardEvent) => {
      if (e.key === "Escape") this.closePanel();
    });

    // Size and rotation.
    const size = this.section(s["image.sizeRotation"], true);
    const width = this.input("img-width", { min: step, step });
    const height = this.input("img-height", { min: step, step });
    size.append(this.row([kit.field(s["image.width"], width), kit.field(s["image.height"], height)], units));
    const lock = kit.el("input", null, undefined, { type: "checkbox" });
    lock.checked = true;
    kit.name(lock, "img-lock");
    size.append(this.check(lock, s["image.lock"]));
    const scale = this.input("img-scale", { min: "1", step: "5" });
    size.append(this.row([kit.field(s["image.scale"], scale)], "%"));
    const original = kit.textButton(s["image.original"], "secondary", () => {
      const p = view.imageProps();
      if (p?.pxWidth) view.setImageSize(p.pxWidth * 0.75, p.pxHeight * 0.75);
    }, "maximize");
    kit.name(original, "img-reset-size");
    size.append(original);
    const angle = this.input("img-rotation", { step: "1" });
    const rotate = kit.textButton(s["image.rotate90"], "secondary", () => {
      const p = view.imageProps();
      if (p) view.setImageRotation(p.rotation + 90);
    }, "rotate");
    kit.name(rotate, "img-rotate-90");
    const angleRow = this.row([kit.field(s["image.angle"], angle)], "°");
    angleRow.append(rotate);
    size.append(angleRow);
    const commitSize = (changed: "w" | "h") => {
      if (!view.imageProps()) return;
      let w = Number(width.value) * unit;
      let hh = Number(height.value) * unit;
      if (lock.checked) {
        if (changed === "w") hh = w / this.aspect;
        else w = hh * this.aspect;
      }
      if (w > 0 && hh > 0) view.setImageSize(w, hh);
    };
    kit.listen(width, "change", () => commitSize("w"));
    kit.listen(height, "change", () => commitSize("h"));
    kit.listen(scale, "change", () => {
      const p = view.imageProps();
      const k = Number(scale.value) / 100;
      if (p && k > 0 && p.pxWidth) view.setImageSize(p.pxWidth * 0.75 * k, p.pxHeight * 0.75 * k);
    });
    kit.listen(angle, "change", () => view.setImageRotation(Number(angle.value)));

    // Text wrapping.
    const wraps = this.section(s["image.wrap"]);
    const group = kit.el("div", "opendox-wrap-choices", undefined, { role: "group", "aria-label": s["image.wrap"] });
    kit.name(group, "img-wraps");
    for (const mode of WRAPS) {
      const b = kit.el("button", "opendox-ui-menu-item", "menuItem", { type: "button", "aria-pressed": "false" });
      b.dataset.mode = mode;
      const label = document.createElement("span");
      label.textContent = s[`wrap.${mode}` as EditorStringKey];
      b.append(wrapIcon(mode), label);
      kit.listen(b, "click", () => view.setImageWrap(mode));
      group.append(b);
      this.wrapChoices.push(b);
    }
    wraps.append(group);

    // Position.
    this.position = this.section(s["image.position"]);
    kit.name(this.position, "position-section");
    const x = this.input("img-x", { step });
    const y = this.input("img-y", { step });
    this.position.append(this.row([kit.field("X", x), kit.field("Y", y)], units));
    const commitOffset = () => view.setImageOffset(Number(x.value) * unit, Number(y.value) * unit);
    kit.listen(x, "change", commitOffset);
    kit.listen(y, "change", commitOffset);

    // Recolour.
    const recolor = this.section(s["image.recolor"]);
    const recolors = kit.el("div", "opendox-recolors", undefined, { role: "group", "aria-label": s["image.recolor"] });
    kit.name(recolors, "recolors");
    for (const r of RECOLORS) {
      const b = kit.el("button", "opendox-ui-menu-item", "menuItem", { type: "button", "aria-pressed": "false" });
      b.dataset.recolor = r;
      const label = document.createElement("span");
      label.textContent = s[`recolor.${r}` as EditorStringKey];
      b.append(kit.el("span", `opendox-swatch opendox-swatch-${r}`, undefined, { "aria-hidden": "true" }), label);
      kit.listen(b, "click", () => view.setImageRecolor(r));
      recolors.append(b);
      this.recolorChoices.push(b);
    }
    recolor.append(recolors);

    // Adjustments: the picture follows a slider live; the document changes on release.
    const adjust = this.section(s["image.adjust"]);
    const sliders: [string, EditorStringKey, string][] = [
      ["img-transparency", "image.transparency", "0"],
      ["img-brightness", "image.brightness", "-100"],
      ["img-contrast", "image.contrast", "-100"],
    ];
    for (const [name, key, min] of sliders) {
      const l = kit.el("label", "opendox-slider");
      const span = document.createElement("span");
      span.textContent = s[key];
      const out = kit.el("output", null);
      kit.name(out, `${name}-out`);
      out.textContent = "0";
      const input = kit.el("input", null, undefined, { type: "range", min, max: "100", step: "1" });
      kit.name(input, name);
      l.append(span, out, input);
      adjust.append(l);
      this.f[name] = input;
      this.outs[name] = out;
      kit.listen(input, "input", () => {
        out.textContent = input.value;
        view.previewImageLook(this.look());
      });
      kit.listen(input, "change", () => {
        const look = this.look();
        view.setImageAdjustments(look.brightness, look.contrast, look.transparency);
      });
    }
    const reset = kit.textButton(s["image.reset"], "secondary", () => view.setImageAdjustments(0, 0, 0), "reset");
    kit.name(reset, "img-reset-adjust");
    adjust.append(reset);

    // Alt text.
    const alt = this.section(s["image.alt"]);
    const area = kit.el("textarea", null);
    kit.name(area, "img-alt");
    alt.append(kit.field(s["image.description"], area));
    kit.listen(area, "change", () => view.setImageAlt(area.value));
    Object.assign(this.f, { "img-width": width, "img-height": height, "img-scale": scale, "img-rotation": angle, "img-x": x, "img-y": y, "img-alt": area });

    const refresh = () => this.refresh();
    kit.later(view.on("selection", refresh));
    kit.later(view.on("edit", refresh));
    kit.later(view.on("remote", refresh));
    kit.later(view.on("layout", () => this.placeBar()));
    kit.listen(document, "scroll", () => this.placeBar(), { capture: true, passive: true });
    kit.listen(window, "resize", () => this.placeBar());
    this.refresh();
  }

  /** Opens the Image options panel. */
  openPanel(): void {
    const top = this.opts.panelTop?.() ?? 0;
    this.panel.style.setProperty("--opendox-panel-top", `${Math.max(0, top)}px`);
    document.body.classList.add("opendox-image-panel-open");
    this.panel.hidden = false;
    this.options.setAttribute("aria-expanded", "true");
    const first = this.panel.querySelector("details");
    if (first) first.open = true;
    this.view.focusEditor();
    this.refresh();
    document.dispatchEvent(new Event(SIDE_PANEL_EVENT));
  }

  closePanel(): void {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    document.body.classList.remove("opendox-image-panel-open");
    this.options.setAttribute("aria-expanded", "false");
    this.view.focusEditor();
    document.dispatchEvent(new Event(SIDE_PANEL_EVENT));
  }

  /** Brings the bar and the panel up to date. Runs by itself on selection changes and edits. */
  refresh(): void {
    this.placeBar();
    this.fillPanel();
  }

  destroy(): void {
    this.kit.dispose();
    document.body.classList.remove("opendox-image-panel-open");
    this.bar.remove();
    this.panel.remove();
    document.dispatchEvent(new Event(SIDE_PANEL_EVENT));
  }

  private openMenu(): void {
    this.menu.hidden = false;
    this.trigger.setAttribute("aria-expanded", "true");
    (this.wrapItems.find((b) => b.getAttribute("aria-checked") === "true") ?? this.wrapItems[0]).focus();
  }

  private closeMenu(): void {
    this.menu.hidden = true;
    this.trigger.setAttribute("aria-expanded", "false");
  }

  private look(): { transparency: number; brightness: number; contrast: number } {
    return {
      transparency: Number(this.f["img-transparency"].value),
      brightness: Number(this.f["img-brightness"].value),
      contrast: Number(this.f["img-contrast"].value),
    };
  }

  private section(title: string, open = false): HTMLElement {
    const d = document.createElement("details");
    d.open = open;
    const summary = document.createElement("summary");
    summary.textContent = title;
    const div = this.kit.el("div", "opendox-panel-section");
    d.append(summary, div);
    this.body.append(d);
    return div;
  }

  private input(name: string, attrs: Record<string, string>): HTMLInputElement {
    return this.kit.number(name, attrs);
  }

  private row(fields: HTMLElement[], unit: string): HTMLElement {
    const row = this.kit.el("div", "opendox-panel-row");
    const u = this.kit.el("span", "opendox-panel-unit", undefined, { "aria-hidden": "true" });
    u.textContent = unit;
    row.append(...fields, u);
    return row;
  }

  private check(input: HTMLInputElement, label: string): HTMLElement {
    const l = this.kit.el("label", "opendox-ui-check", "check");
    const span = document.createElement("span");
    span.textContent = label;
    l.append(input, span);
    return l;
  }

  /** Under the picture (above it if there's no room), kept on screen. */
  private placeBar(): void {
    const view = this.view;
    const rect = view.selectedImage ? view.imageClientRect() : undefined;
    const props = view.selectedImage ? view.imageProps() : undefined;
    if (!rect || !props || view.readOnly) {
      this.bar.hidden = true;
      this.closeMenu();
      return;
    }
    this.bar.hidden = false;
    const wrap = props.inTable ? "inline" : props.wrap;
    this.trigger.querySelector(".opendox-wrap-current")?.replaceChildren(wrapIcon(wrap));
    this.trigger.setAttribute("aria-label", say(this.s, "image.wrapNow", { mode: this.s[`wrap.${wrap}` as EditorStringKey] }));
    for (const b of this.wrapItems) {
      b.setAttribute("aria-checked", String(b.dataset.mode === wrap));
      // In a table cell a picture is always in line.
      b.disabled = props.inTable && b.dataset.mode !== "inline";
    }
    const { width, height } = this.bar.getBoundingClientRect();
    const below = rect.bottom + 8;
    const top = below + height + 8 < innerHeight ? below : Math.max(8, rect.top - height - 8);
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - width / 2), innerWidth - width - 8);
    this.bar.style.top = `${top}px`;
    this.bar.style.left = `${left}px`;
  }

  private fillPanel(): void {
    const p = this.view.selectedImage ? this.view.imageProps() : undefined;
    this.empty.hidden = Boolean(p);
    this.body.hidden = !p;
    if (!p || this.panel.hidden) return;
    this.aspect = p.width / p.height;
    const active = document.activeElement;
    const set = (name: string, v: string) => {
      if (this.f[name] !== active) this.f[name].value = v;
    };
    const inUnits = (pt: number) => String(Math.round((pt / PT_PER[this.units]) * 100) / 100);
    set("img-width", inUnits(p.width));
    set("img-height", inUnits(p.height));
    set("img-scale", p.pxWidth ? String(Math.round((p.width / (p.pxWidth * 0.75)) * 100)) : "100");
    set("img-rotation", String(Math.round(p.rotation * 10) / 10));
    const wrap = p.inTable ? "inline" : p.wrap;
    for (const b of this.wrapChoices) {
      b.setAttribute("aria-pressed", String(b.dataset.mode === wrap));
      b.disabled = p.inTable && b.dataset.mode !== "inline";
    }
    const positioned = wrap !== "inline";
    this.position.classList.toggle("opendox-off", !positioned);
    (this.f["img-x"] as HTMLInputElement).disabled = !positioned;
    (this.f["img-y"] as HTMLInputElement).disabled = !positioned || wrap === "break";
    set("img-x", inUnits(p.x));
    set("img-y", inUnits(p.y));
    for (const b of this.recolorChoices) b.setAttribute("aria-pressed", String(b.dataset.recolor === p.recolor));
    for (const [name, v] of [["img-transparency", p.transparency], ["img-brightness", p.brightness], ["img-contrast", p.contrast]] as const) {
      set(name, String(Math.round(v)));
      this.outs[name].textContent = String(Math.round(v));
    }
    set("img-alt", this.view.imageAlt());
  }
}
