// Selects drawn as eFakta menus, with icons from the page's sprite. Everything else the page
// shows comes from the editor package.

/** An icon from the sprite in index.html (Lucide-style, 24 × 24, stroke 2). */
export function icon(name, className = "icon") {
  return `<svg class="${className}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}

const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
let uid = 0;

/**
 * Draws a `<select>` as a button opening an eFakta menu (a listbox in the top layer, so no box
 * clips it). The native select stays in the DOM, hidden, as the source of truth: code that sets
 * its `value` (or adds options) and listens for `change` works unchanged, and the button
 * follows it.
 */
export function enhanceSelect(select, className = "") {
  const id = `sel-${++uid}`;
  const name = select.getAttribute("aria-label") ?? select.labels?.[0]?.textContent.trim() ?? "";
  const button = document.createElement("button");
  button.type = "button";
  button.id = `${id}-button`;
  button.className = `select-button ${className}`.trim();
  button.setAttribute("aria-haspopup", "listbox");
  button.setAttribute("aria-expanded", "false");
  const nameEl = document.createElement("span");
  nameEl.id = `${id}-name`;
  nameEl.className = "visually-hidden";
  nameEl.textContent = name;
  const valueEl = document.createElement("span");
  valueEl.id = `${id}-value`;
  valueEl.className = "select-value";
  button.setAttribute("aria-labelledby", `${nameEl.id} ${valueEl.id}`);
  button.innerHTML = icon("chevron-down", "icon chevron");
  button.prepend(nameEl, valueEl);

  const list = document.createElement("div");
  list.id = `${id}-list`;
  list.className = "menu-list listbox";
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-labelledby", nameEl.id);
  list.popover = "manual";
  button.setAttribute("aria-controls", list.id);

  select.classList.add("native-select");
  select.tabIndex = -1;
  select.setAttribute("aria-hidden", "true");
  // Labels pointing at the hidden select now name the button.
  for (const label of select.labels ?? []) label.htmlFor = button.id;
  select.after(button, list);

  const sync = () => {
    valueEl.textContent = select.selectedOptions[0]?.textContent ?? "";
    button.disabled = select.disabled;
  };
  Object.defineProperty(select, "value", {
    configurable: true,
    get() {
      return nativeValue.get.call(this);
    },
    set(v) {
      nativeValue.set.call(this, v);
      sync();
    },
  });
  // `disabled` is set on the select by read-only mode; mirror it.
  new MutationObserver(sync).observe(select, { attributes: true, attributeFilter: ["disabled"], childList: true, subtree: true });
  select.addEventListener("change", sync);

  const options = () => [...list.querySelectorAll("[role=option]")];
  const isOpen = () => list.matches(":popover-open");
  const open = () => {
    list.replaceChildren(
      ...[...select.options].map((o) => {
        const item = document.createElement("div");
        item.className = "menu-item";
        item.setAttribute("role", "option");
        item.tabIndex = -1;
        item.dataset.value = o.value;
        item.setAttribute("aria-selected", String(o.selected));
        item.innerHTML = `<span></span>${icon("check", "icon tick")}`;
        item.firstChild.textContent = o.textContent;
        return item;
      }),
    );
    list.showPopover();
    const r = button.getBoundingClientRect();
    list.style.minWidth = `${Math.max(r.width, 160)}px`;
    const { width, height } = list.getBoundingClientRect();
    const below = r.bottom + 6;
    list.style.left = `${Math.max(8, Math.min(r.left, innerWidth - width - 8))}px`;
    list.style.top = `${below + height + 8 <= innerHeight ? below : Math.max(8, r.top - height - 6)}px`;
    button.setAttribute("aria-expanded", "true");
    const current = options().find((o) => o.getAttribute("aria-selected") === "true") ?? options()[0];
    current?.focus();
    current?.scrollIntoView({ block: "nearest" });
  };
  const close = (refocus) => {
    if (!isOpen()) return;
    list.hidePopover();
    button.setAttribute("aria-expanded", "false");
    if (refocus) button.focus();
  };
  const choose = (item) => {
    close(false);
    if (item.dataset.value !== select.value) {
      nativeValue.set.call(select, item.dataset.value);
      sync();
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
    // A change handler may have moved focus on (to the editor); otherwise it returns here.
    if (!document.activeElement || document.activeElement === document.body) button.focus();
  };

  button.addEventListener("click", () => (isOpen() ? close(false) : open()));
  button.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      open();
    }
  });
  list.addEventListener("click", (e) => {
    const item = e.target.closest("[role=option]");
    if (item) choose(item);
  });
  list.addEventListener("keydown", (e) => {
    const items = options();
    const i = items.indexOf(document.activeElement);
    let next = null;
    if (e.key === "ArrowDown") next = items[Math.min(items.length - 1, i + 1)];
    else if (e.key === "ArrowUp") next = items[Math.max(0, i - 1)];
    else if (e.key === "Home") next = items[0];
    else if (e.key === "End") next = items.at(-1);
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (items[i]) choose(items[i]);
      return;
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else if (e.key === "Tab") {
      close(true);
      return;
    } else return;
    e.preventDefault();
    next?.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (isOpen() && !list.contains(e.target) && !button.contains(e.target)) close(false);
  });
  addEventListener("resize", () => close(false));
  addEventListener("scroll", () => close(false), { passive: true });
  sync();
  return button;
}
