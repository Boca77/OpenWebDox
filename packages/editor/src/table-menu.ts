/** Right-click inside a table: row and column commands, as in Google Docs. */

import { stringsFor, type EditorLanguage, type EditorStringKey, type EditorStrings } from "./strings.js";
import { Kit, menuKeys, type ComponentOptions } from "./ui.js";
import type { EditorView, TableCommand } from "./view.js";

export interface TableMenuOptions extends ComponentOptions {
  language?: EditorLanguage;
  strings?: Partial<EditorStrings>;
}

const ITEMS: ([TableCommand, EditorStringKey, string] | null)[] = [
  ["insertRowAbove", "table.rowAbove", "rows-above"],
  ["insertRowBelow", "table.rowBelow", "rows-below"],
  ["insertColumnLeft", "table.colLeft", "cols-left"],
  ["insertColumnRight", "table.colRight", "cols-right"],
  null,
  ["deleteRow", "table.deleteRow", "trash"],
  ["deleteColumn", "table.deleteCol", "trash"],
  ["deleteTable", "table.delete", "trash"],
];

export class TableMenu {
  readonly element: HTMLElement;
  private readonly kit: Kit;

  constructor(
    private readonly view: EditorView,
    options: TableMenuOptions = {},
  ) {
    const kit = (this.kit = new Kit(options));
    const s = stringsFor(options.language ?? "en", options.strings);
    const menu = (this.element = kit.el("ul", "opendox-ui opendox-ui-menu opendox-table-menu", "menu", { role: "menu", "aria-label": s["table.menu"] }));
    kit.name(menu, "table-menu");
    menu.hidden = true;
    for (const item of ITEMS) {
      const li = document.createElement("li");
      if (!item) {
        li.setAttribute("role", "separator");
        li.className = "opendox-ui-menu-sep";
        li.classList.add(...(kit.cls.menuSeparator?.split(/\s+/).filter(Boolean) ?? []));
      } else {
        li.setAttribute("role", "none");
        const b = kit.menuItem(s[item[1]], item[2]);
        b.dataset.cmd = item[0];
        if (item[0].startsWith("delete")) b.classList.add("opendox-ui-danger");
        li.append(b);
      }
      menu.append(li);
    }
    document.body.append(menu);

    const items = () => [...menu.querySelectorAll<HTMLButtonElement>("button")];
    // Runs after the view's own contextmenu handler has moved the caret to the click.
    kit.listen(view.element, "contextmenu", (e: MouseEvent) => {
      if (!view.tableInfo() || view.readOnly) {
        this.close();
        return;
      }
      e.preventDefault();
      menu.hidden = false;
      const { width, height } = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(e.clientX, innerWidth - width - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(e.clientY, innerHeight - height - 8))}px`;
      items()[0].focus();
    });
    kit.listen(menu, "click", (e: MouseEvent) => {
      const b = (e.target as Element).closest<HTMLButtonElement>("button");
      if (!b) return;
      this.close();
      view.tableCommand(b.dataset.cmd as TableCommand);
      view.focusEditor();
    });
    menuKeys(kit, menu, "button", () => {
      this.close();
      view.focusEditor();
    });
    kit.listen(document, "pointerdown", (e: PointerEvent) => {
      if (!menu.hidden && !menu.contains(e.target as Node)) this.close();
    });
    kit.listen(document, "scroll", () => this.close(), { capture: true, passive: true });
  }

  close(): void {
    this.element.hidden = true;
  }

  destroy(): void {
    this.kit.dispose();
    this.element.remove();
  }
}
