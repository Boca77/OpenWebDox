// The demo page: the editor package's createEditor does everything (toolbar, comments, outline,
// page setup, picture tools, Open and Download, collaboration); this file only seeds a sample
// document, styles the package's parts like eFakta, and adds the page's own bar.
import { createEditor } from "../packages/editor/dist/engine.js";
import { openBrowserFontLibrary } from "../packages/editor/dist/index.js";
import { applyI18n, formatDateTime, lang, t } from "./i18n.js";
import { enhanceSelect } from "./ui.js";

// Collaboration: open /demo/?doc=<id> in several tabs (needs `npm run sync-server`).
// Optional: &server=ws://host:port, &name=<display name>, &token=<access token> for a server
// started with --secret (opendox-server --secret S --issue <doc> view|edit <seconds>).
const params = new URLSearchParams(location.search);
const DOC_ID = params.get("doc");
const SERVER = params.get("server") ?? "ws://127.0.0.1:5175";
const PEOPLE = ["Ada", "Grace", "Alan", "Edsger", "Barbara", "Ken"];

// Fonts for scripts the bundled ones don't cover, downloaded by `npm run fetch-fonts` (too big
// for the repo) and loaded only when a document has characters nothing else can draw.
// Japanese kana selects JP so kanji take Japanese forms; Han alone, SC; Hangul, KR.
const FALLBACK_FONTS = [
  { family: "Noto Sans JP", url: "../fonts/noto/NotoSansJP-Regular.otf", needs: /[぀-ヿ]/ },
  { family: "Noto Sans SC", url: "../fonts/noto/NotoSansSC-Regular.otf", needs: /[㐀-鿿豈-﫿　-〿＀-￯]/ },
  { family: "Noto Sans KR", url: "../fonts/noto/NotoSansKR-Regular.otf", needs: /[ᄀ-ᇿ㄰-㆏가-힯]/ },
];

// Colour choices for text and highlight (Google Docs' palette, light row then strong row).
const SWATCHES = [
  "#f28b82", "#fbbc04", "#fff475", "#ccff90", "#a7ffeb", "#cbf0f8", "#aecbfa", "#d7aefb",
  "#5f6368", "#c5221f", "#e8710a", "#f9ab00", "#188038", "#1967d2", "#9334e6", "#b31412",
];

// Opening of "Alice's Adventures in Wonderland" (Lewis Carroll, 1865; public domain).
const ALICE = [
  "Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice “without pictures or conversations?”",
  "So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.",
  "There was nothing so very remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!” (when she thought it over afterwards, it occurred to her that she ought to have wondered at this, but at the time it all seemed quite natural); but when the Rabbit actually took a watch out of its waistcoat-pocket, and looked at it, and then hurried on, Alice started to her feet, for it flashed across her mind that she had never before seen a rabbit with either a waistcoat-pocket, or a watch to take out of it, and burning with curiosity, she ran across the field after it, and fortunately was just in time to see it pop down a large rabbit-hole under the hedge.",
  "In another moment down went Alice after it, never once considering how in the world she was to get out again.",
  "The rabbit-hole went straight on like a tunnel for some way, and then dipped suddenly down, so suddenly that Alice had not a moment to think about stopping herself before she found herself falling down a very deep well.",
  "Mixed scripts on one line: the word for hello is مرحبا, a family emoji 👨‍👩‍👧 stays whole, and café with a combining accent never splits.",
];

const CAST = [
  ["Character", "First seen", "Note"],
  ["Alice", "Chapter 1", "Follows the White Rabbit down the hole"],
  ["White Rabbit", "Chapter 1", "Carries a watch in its waistcoat-pocket"],
];

// A sample list at the end: numbered with a nested level, then a checklist.
const LIST = [
  ["Things Alice found on the way down", 0],
  ["Cupboards and book-shelves", 2, 0],
  ["Maps and pictures hung upon pegs", 2, 0],
  ["A jar labelled “ORANGE MARMALADE”", 2, 1],
  ["It was empty", 2, 2],
  ["A little golden key", 2, 0],
  ["Drink the bottle marked “DRINK ME”", 3, 0, true],
  ["Find the way into the loveliest garden", 3, 0],
];

/** The package's parts wear the page's own classes (its default look is off). */
const CLASSES = {
  button: "tb",
  icon: "icon",
  menu: "menu-list",
  menuItem: "menu-item",
  menuSeparator: "menu-sep",
  popover: "popover",
  popoverActions: "popover-actions",
  primary: "btn-primary",
  secondary: "btn-secondary",
  field: "field",
  check: "check",
  label: "field-label",
  overlay: "modal-overlay",
  dialog: "modal-box",
  dialogHeader: "modal-header",
  dialogTitle: "modal-title",
  dialogClose: "modal-close",
  dialogFooter: "modal-footer",
  error: "field-error",
  toast: "toast",
  sectionLabel: "section-label",
  avatar: "avatar",
};
const TOOLBAR_CLASSES = {
  group: "group",
  separator: "sep",
  button: "tb",
  icon: "icon",
  anchor: "anchor",
  popover: "popover",
  popoverRight: "popover-right",
  popoverActions: "popover-actions",
  menuItem: "menu-item",
  menuSeparator: "menu-sep",
  primary: "btn-primary",
  secondary: "btn-secondary",
  field: "field",
  row: "row",
  swatchTool: "swatch-tool",
  colorBar: "bar",
  check: "check",
  dropZone: "drop-zone",
  status: "status",
};

const $ = (id) => document.getElementById(id);
/** Length in Unicode code points, the unit the engine counts positions in. */
const cpLen = (s) => [...s].length;

async function main() {
  applyI18n();
  $("stats").hidden = !params.has("debug");
  setUpThemeToggle();
  const name = params.get("name") ?? PEOPLE[Math.floor(Math.random() * PEOPLE.length)];

  const created = await createEditor($("pages"), {
    toolbar: $("format-bar"),
    toolbarOptions: { colors: SWATCHES, classes: TOOLBAR_CLASSES },
    language: lang,
    locale: document.documentElement.lang,
    classes: CLASSES,
    idPrefix: "",
    theme: false,
    outline: { host: $("outline") },
    comments: { formatTime: formatDateTime },
    imageTools: { panelTop: () => document.querySelector("header").getBoundingClientRect().bottom },
    files: { title: () => DOC_ID ?? t("doc.untitled"), fileName: () => "opendox" },
    presence: $("presence-slot"),
    fontLibrary: await openBrowserFontLibrary("opendox-demo-fonts"),
    fallbackFonts: FALLBACK_FONTS,
    // A shared document starts from whatever the server has, so no sample text is seeded
    // (two tabs seeding at once would each add a copy).
    prepare: DOC_ID ? undefined : seedSample,
    offline: DOC_ID ?? undefined,
    // A server started with --secret needs a token from your app: &token=... in the page URL.
    collaborate: DOC_ID ? { url: `${SERVER}/doc/${encodeURIComponent(DOC_ID)}`, name, token: params.get("token") ?? undefined } : undefined,
  });
  const { editor, view, collaboration: collab, localCopy: local, fontsLoaded } = created;
  if (DOC_ID) $("s-doc").textContent = DOC_ID;

  // Selects drawn as eFakta menus.
  for (const [id, cls] of [["para-style", "w-style"], ["font", "w-font"], ["font-size", "w-size"], ["zoom", "w-zoom"], ["paper", "as-field"]]) {
    enhanceSelect($(id), cls);
  }
  for (const id of ["line-spacing", "space-before", "space-after"]) enhanceSelect($(id));

  // Debug figures (?debug=1).
  view.on("layout", () => {
    $("s-pages").textContent = String(view.renderer.pages.length);
  });
  view.onUpdate = ({ layoutMs, render }) => {
    $("s-layout").textContent = `${layoutMs.toFixed(1)} ms`;
    $("s-render").textContent = `${render.ms.toFixed(1)} ms`;
  };
  view.on("selection", () => {
    const c = view.tableInfo();
    $("s-cell").textContent = c ? `row ${c.row + 1}, col ${c.col + 1} of ${c.rows} × ${c.cols}` : "–";
  });
  // Keep the outline below the sticky header, whose height changes as the toolbar wraps.
  const header = document.querySelector("header");
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--header-height", `${header.offsetHeight}px`);
  }).observe(header);
  view.focusEditor();

  // Exposed for automated browser checks.
  window.opendox = { editor, view, collab, local, created };
  // Checks compare glyph fonts, so they wait for every face, not just first paint.
  await fontsLoaded;
  document.body.dataset.ready = "true";
}

/**
 * Light / dark switch. The choice is kept where eFakta keeps its own (localStorage.darkMode,
 * '1' / '0'), which theme.js reads on the next load; a ?theme= in the address still wins.
 */
function setUpThemeToggle() {
  const root = document.documentElement;
  const button = $("theme-toggle");
  const sync = () => button.setAttribute("aria-pressed", String(root.dataset.theme === "dark"));
  button.addEventListener("click", () => {
    const dark = root.dataset.theme !== "dark";
    root.classList.add("theme-switching");
    if (dark) root.dataset.theme = "dark";
    else delete root.dataset.theme;
    try {
      localStorage.setItem("darkMode", dark ? "1" : "0");
    } catch {
      // Storage blocked: the switch still works for this visit.
    }
    sync();
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove("theme-switching")));
  });
  sync();
}

function seedSample(editor) {
  const sections = [];
  for (let i = 1; i <= 4; i++) sections.push(`Section ${i}`, ...ALICE);
  const text = sections.join("\n");
  editor.insert(0, text);
  editor.layout();
  // Section titles are Heading 1 (style code 3), so they show in the outline.
  for (let i = 1; i <= 4; i++) {
    const at = cpLen(text.slice(0, text.indexOf(`Section ${i}`)));
    editor.set_paragraph_style(at, at, 3);
  }
  editor.layout();

  // A sample table at the end of Section 1.
  const endOfSection1 = cpLen(text.slice(0, text.indexOf("\nSection 2")));
  let cell = editor.insert_table(endOfSection1, CAST.length, CAST[0].length);
  for (const value of CAST.flat()) {
    editor.layout();
    const after = editor.insert(cell, value);
    editor.layout();
    cell = editor.next_cell(after) ?? after;
  }

  // The list, after everything else. Kinds: 0 plain, 1 bullets, 2 numbers, 3 checklist.
  editor.layout();
  let at = editor.len();
  for (const [line, kind, level = 0, ticked = false] of LIST) {
    at = editor.insert(at, `\n${line}`);
    editor.layout();
    // A new line continues the list (and level) of the line before it, as Enter does.
    editor.set_list(at, at, kind);
    editor.layout();
    for (let cur = editor.paragraph_format(at)[8]; kind && cur !== level; cur += cur < level ? 1 : -1) {
      editor.indent(at, at, cur < level);
      editor.layout();
    }
    if (kind === 3) editor.set_checked(at, ticked);
    // The list's introduction is a Heading 2 (style code 4).
    if (line === LIST[0][0]) editor.set_paragraph_style(at, at, 4);
    editor.layout();
  }
}

main().catch((err) => {
  const p = document.createElement("p");
  p.id = "error";
  p.textContent = t("error.start", { error: String(err) });
  document.body.append(p);
  console.error(err);
});
