// End-to-end check for adding fonts. Part 1, the package (demo/minimal.html, plus an editor
// made there with only Noto Sans): the Add font button shows only when the app gives
// onAddFont; a font dropped on the drop zone or the button, or picked in the file dialog,
// goes to the app and then into the editor and its font menu, and text set in it uses it;
// web fonts, junk and files the app refuses are refused with a reason; the same file twice
// adds one menu entry; view-only refuses drops; `view.addFont` and `extraFonts` list fonts
// too. Part 2, the demo's font library: a font added in one tab reaches a tab already open,
// and survives a reload.
//
// Needs `npm run serve` running. Usage: node scripts/e2e-fonts.mjs
// Set CHROME to the browser binary if it isn't at the default Windows path.
import { spawn } from "node:child_process";
import { resolve } from "node:path";

const PORT = 9353;
const ORIGIN = "http://127.0.0.1:5174";
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, [
  "--headless=new",
  `--remote-debugging-port=${PORT}`,
  "--window-size=1200,900",
  "--user-data-dir=" + process.env.TEMP + "/opendox-fonts-profile",
  "about:blank",
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
  if (!ok) failures++;
};

/** A page driven over its own DevTools connection. */
async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (pending.has(m.id)) pending.get(m.id)(m);
    if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  });
  const send = (method, params = {}) =>
    new Promise((r) => {
      pending.set(++id, r);
      ws.send(JSON.stringify({ id, method, params }));
    });
  const ev = async (expr) => {
    const m = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (m.result?.exceptionDetails) throw new Error(JSON.stringify(m.result.exceptionDetails));
    return m.result.result.value;
  };
  await send("Runtime.enable");
  const open = async (url, ready = "document.body?.dataset.ready === 'true'") => {
    await send("Page.navigate", { url });
    await sleep(300);
    for (let i = 0; i < 150 && !(await ev(ready).catch(() => false)); i++) await sleep(100);
  };
  return { send, ev, open, errors, close: () => ws.close() };
}

let targets;
// Up to 30 s: a cold start on a CI machine takes more than 10.
for (let i = 0; i < 150 && !targets?.some((t) => t.type === "page"); i++) {
  await sleep(200);
  targets = await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.json()).catch(() => null);
}
const a = await connect(targets.find((t) => t.type === "page").webSocketDebuggerUrl);

const FONT = (name) => `${ORIGIN}/fonts/noto/${name}`;
/** Drops files on an element the way a browser does; returns whether the drag was taken. */
const drop = (target, files) =>
  a.ev(`(async () => {
    const dt = new DataTransfer();
    for (const f of ${JSON.stringify(files)}) {
      const data = f.url ? await (await fetch(f.url)).arrayBuffer() : new TextEncoder().encode(f.text);
      dt.items.add(new File([data], f.name));
    }
    const t = ${target};
    const fire = (type) => { const e = new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }); t.dispatchEvent(e); return e; };
    fire("dragenter");
    const taken = fire("dragover").defaultPrevented;
    const marked = "drag" in t.dataset;
    fire("drop");
    return { taken, marked, unmarked: !("drag" in t.dataset) };
  })()`);
const tb = (name) => `window.second.toolbar.control(${JSON.stringify(name)})`;
/** Waits for the font panel's status line to change from `before`, and returns it. */
async function statusAfter(before) {
  for (let i = 0; i < 50; i++) {
    const s = await a.ev(`${tb("font-status")}.textContent`);
    if (s && s !== before) return s;
    await sleep(100);
  }
  return a.ev(`${tb("font-status")}.textContent`);
}
const menu = () => a.ev(`[...${tb("font")}.options].map((o) => o.text)`);
const kept = () => a.ev("window.kept.map((k) => k.name + ':' + k.families.join('|'))");

// ── Part 1: the package ──
await a.open(`${ORIGIN}/demo/minimal.html`);
check("no Add font button without a font library", await a.ev("window.opendox.toolbar.control('font-add') === undefined"));
check("a font library brings the button", await a.ev(`(async () => {
  const { createEditor } = await import("/packages/editor/dist/engine.js");
  const host = document.createElement("div");
  document.body.append(host);
  const made = await createEditor(host, { fontLibrary: { all: async () => [], add: async () => {} }, text: "x" });
  const shown = made.toolbar.control("font-add") !== undefined;
  made.destroy();
  host.remove();
  return shown;
})()`));
// Every part an editor adds to the page, to check that destroy takes them all away.
const PARTS = ".opendox-toolbar, .opendox-comments, .opendox-outline, .opendox-link-bubble, .opendox-table-menu, .opendox-image-bar, .opendox-image-panel, .opendox-ui-overlay, .opendox-file-input, .opendox-tb-fonts";
const partsBefore = await a.ev(`document.querySelectorAll(${JSON.stringify(PARTS)}).length`);

await a.ev(`(async () => {
  const { createEditor, BUNDLED_FONTS } = await import("/packages/editor/dist/engine.js");
  const host = document.createElement("div");
  host.style.cssText = "position: relative; height: 400px; overflow: auto";
  document.body.append(host);
  window.kept = [];
  window.refuse = false;
  window.second = await createEditor(host, {
    fonts: [BUNDLED_FONTS.sans, BUNDLED_FONTS.arabic],
    text: "Hello there",
    toolbarOptions: {
      fonts: [{ label: "Noto Sans", family: null }],
      onAddFont: async (f) => {
        await new Promise((r) => setTimeout(r, 20));
        if (window.refuse) throw new Error("the library is full");
        window.kept.push({ name: f.file.name, families: f.families, size: f.data.length });
      },
    },
  });
  await window.second.fontsLoaded;
})()`);
check("Add font button beside the font menu", await a.ev(`${tb("font-add")}?.getAttribute("aria-label") === "Add font" && ${tb("font")}.parentElement === ${tb("font-add")}.parentElement.parentElement`));
check("menu starts with the app's list", JSON.stringify(await menu()) === '["Noto Sans"]', JSON.stringify(await menu()));

await a.ev(`${tb("font-add")}.click()`);
check("the button opens the panel", await a.ev(`!${tb("font-panel")}.hidden && ${tb("font-add")}.getAttribute("aria-expanded") === "true"`));
check("…with the drop zone focused", await a.ev(`document.activeElement === ${tb("font-drop")}`));
check("…and its words", (await a.ev(`${tb("font-drop")}.textContent`)) === "Drop TTF or OTF font files here, or choose files");

let r = await drop(tb("font-drop"), [{ url: FONT("NotoSerif-Regular.ttf"), name: "NotoSerif-Regular.ttf" }]);
check("a dragged font is taken, and the zone shows it", r.taken && r.marked && r.unmarked, JSON.stringify(r));
let status = await statusAfter("");
check("dropped font: says it was added", status === "Added Noto Serif.", status);
check("…the app got it, with its family", JSON.stringify(await kept()) === '["NotoSerif-Regular.ttf:Noto Serif"]', JSON.stringify(await kept()));
check("…the menu lists it", JSON.stringify(await menu()) === '["Noto Sans","Noto Serif"]', JSON.stringify(await menu()));
check("…the view lists it", JSON.stringify(await a.ev("window.second.view.fontFamilyNames")) === '["Noto Serif"]');

const firstGlyphFont = () => a.ev("window.second.editor.page_glyphs(0)[0]");
const before = await firstGlyphFont();
await a.ev(`(() => { const v = window.second.view; v.setSelection(0, 5); const s = ${tb("font")}; s.value = "Noto Serif"; s.dispatchEvent(new Event("change")); })()`);
await sleep(100);
check("text set in it is drawn with it", before === 0 && (await firstGlyphFont()) === 2, `${before} -> ${await firstGlyphFont()}`);
check("…and the menu shows it", (await a.ev(`${tb("font")}.value`)) === "Noto Serif");

r = await drop(tb("font-drop"), [{ url: FONT("NotoSerif-Regular.ttf"), name: "again.ttf" }]);
status = await statusAfter("");
await sleep(200);
check("the same file again: one menu entry", (await menu()).filter((f) => f === "Noto Serif").length === 1, JSON.stringify(await menu()));

await a.ev(`${tb("font-add")}.click()`); // closes
check("the button closes the panel again", await a.ev(`${tb("font-panel")}.hidden`));
r = await drop(tb("font-add"), [{ url: FONT("NotoSerif-Bold.ttf"), name: "NotoSerif-Bold.ttf" }]);
status = await statusAfter("");
check("dropped on the button: taken, panel opens, added", r.taken && status === "Added Noto Serif." && (await a.ev(`!${tb("font-panel")}.hidden`)), `${JSON.stringify(r)} ${status}`);

r = await drop(tb("font-drop"), [{ text: "wOF2 a web font, compressed", name: "font.woff2" }]);
status = await statusAfter(status);
check("a web font is refused, saying why", status === "font.woff2: web fonts (WOFF, WOFF2) can't be used. Add the TTF or OTF file.", status);
r = await drop(tb("font-drop"), [{ text: "shopping list", name: "notes.ttf" }]);
status = await statusAfter(status);
check("junk is refused", status === "notes.ttf isn't a font file.", status);
check("…neither reached the app", (await kept()).length === 3, JSON.stringify(await kept()));

await a.ev("window.refuse = true");
r = await drop(tb("font-drop"), [{ url: FONT("NotoSansSymbols2-Regular.ttf"), name: "Symbols.ttf" }]);
status = await statusAfter(status);
check("the app refuses: its reason is shown", status === "Symbols.ttf wasn't added: the library is full", status);
check("…and the font isn't added", !(await menu()).includes("Noto Sans Symbols 2") && !(await a.ev("window.second.view.fontFamilyNames.includes('Noto Sans Symbols 2')")));
await a.ev("window.refuse = false");

r = await drop(tb("font-drop"), [
  { url: FONT("NotoSansSymbols2-Regular.ttf"), name: "Symbols.ttf" },
  { text: "nope", name: "nope.otf" },
]);
status = await statusAfter(status);
check("several files at once: each one reported", status === "Added Noto Sans Symbols 2. nope.otf isn't a font file.", status);

// The file dialog.
const fileInput = (await a.send("Runtime.evaluate", { expression: tb("font-file") })).result.result.objectId;
await a.send("DOM.enable");
const picked = await a.send("DOM.setFileInputFiles", { objectId: fileInput, files: [resolve("fonts/noto/NotoEmoji-Regular.ttf")] });
if (picked.error) console.log("setFileInputFiles:", JSON.stringify(picked.error));
status = await statusAfter(status);
check("a font picked in the file dialog is added", status === "Added Noto Emoji." && (await menu()).includes("Noto Emoji"), status);
check("the dialog takes font files", (await a.ev(`${tb("font-file")}.accept`)).includes(".ttf") && (await a.ev(`${tb("font-file")}.multiple`)));

await a.ev(`${tb("font-drop")}.focus()`);
await a.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await a.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await sleep(50);
check("Escape closes the panel, focus back on the button", await a.ev(`${tb("font-panel")}.hidden && document.activeElement === ${tb("font-add")}`));

await a.ev("window.second.view.setReadOnly(true); window.second.toolbar.refresh()");
r = await drop(tb("font-add"), [{ url: FONT("NotoSansArabic-Regular.ttf"), name: "Arabic.ttf" }]);
check("view-only: button disabled, drops not taken", (await a.ev(`${tb("font-add")}.disabled`)) && !r.taken, JSON.stringify(r));
await a.ev("window.second.view.setReadOnly(false); window.second.toolbar.refresh()");

// Fonts the app adds itself (its library, or another person's addition).
const families = await a.ev(`(async () => window.second.view.addFont(await (await fetch(${JSON.stringify(FONT("NotoSansArabic-Regular.ttf"))})).arrayBuffer()))()`);
check("view.addFont returns the families, and the menu lists them", JSON.stringify(families) === '["Noto Sans Arabic"]' && (await menu()).includes("Noto Sans Arabic"), JSON.stringify(families));
const thrown = await a.ev(`(() => { try { window.second.view.addFont(new TextEncoder().encode("wOFF....")); return "no error"; } catch (e) { return e.name + ":" + e.code; } })()`);
check("view.addFont throws FontError for a web font", thrown === "FontError:web-font", thrown);

const extra = await a.ev(`(async () => {
  const { createEditor, BUNDLED_FONTS } = await import("/packages/editor/dist/engine.js");
  const host = document.createElement("div");
  document.body.append(host);
  const made = await createEditor(host, {
    fonts: [BUNDLED_FONTS.sans],
    extraFonts: [BUNDLED_FONTS.serif, "/fonts/noto/missing.ttf", new TextEncoder().encode("junk")],
  });
  await made.fontsLoaded;
  const out = { families: [...made.view.fontFamilyNames], menu: [...made.toolbar.control("font").options].map((o) => o.text) };
  made.destroy();
  return out;
})()`);
check("extraFonts: loaded and listed, bad ones skipped", JSON.stringify(extra.families) === '["Noto Serif"]' && extra.menu.filter((f) => f === "Noto Serif").length === 1, JSON.stringify(extra));

await a.ev("window.second.destroy()");
const partsAfter = await a.ev(`document.querySelectorAll(${JSON.stringify(PARTS)}).length`);
check("destroy: nothing left behind", partsAfter === partsBefore, `${partsBefore} -> ${partsAfter}`);
check("no errors on the page", a.errors.length === 0, a.errors.join(" | "));

// ── Part 2: the demo's font library ──
const DEMO = `${ORIGIN}/demo/?lang=en`;
await a.open(DEMO);
await a.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("opendox-demo-fonts"); q.onsuccess = q.onerror = q.onblocked = () => r(); })`);
await a.open(DEMO);
const bTarget = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(`${ORIGIN}/demo/`)}`, { method: "PUT" }).then((x) => x.json());
const b = await connect(bTarget.webSocketDebuggerUrl);
await b.open(`${ORIGIN}/demo/`);
check("demo: Add font in Macedonian", (await b.ev("document.getElementById('font-add').getAttribute('aria-label')")) === "Додај фонт");

// A font the demo doesn't have: Noto Serif, renamed (same length, so nothing else moves).
await a.ev(`(async () => {
  const bytes = new Uint8Array(await (await fetch("/fonts/noto/NotoSerif-Regular.ttf")).arrayBuffer());
  const swap = (from, to) => {
    for (let i = 0; i + from.length <= bytes.length; i++) {
      let same = true;
      for (let j = 0; j < from.length && same; j++) same = bytes[i + j] === from[j];
      if (same) bytes.set(to, i);
    }
  };
  const ascii = (s) => [...s].map((c) => c.charCodeAt(0));
  const utf16 = (s) => [...s].flatMap((c) => [0, c.charCodeAt(0)]);
  swap(utf16("Noto Serif"), utf16("Demo Serif"));
  swap(ascii("Noto Serif"), ascii("Demo Serif"));
  window.demoSerif = bytes;
})()`);
await a.ev(`(() => {
  const dt = new DataTransfer();
  dt.items.add(new File([window.demoSerif], "DemoSerif.ttf"));
  document.getElementById("font-add").click();
  document.getElementById("font-drop").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
})()`);
let demoStatus = "";
for (let i = 0; i < 50 && !demoStatus; i++) {
  await sleep(100);
  demoStatus = await a.ev("document.getElementById('font-status').textContent");
}
check("demo: a font dropped is added", demoStatus === "Added Demo Serif." && (await a.ev("[...document.getElementById('font').options].some((o) => o.value === 'Demo Serif')")), demoStatus);
const inB = async () => b.ev("[...document.getElementById('font').options].some((o) => o.value === 'Demo Serif')");
let reached = false;
for (let i = 0; i < 30 && !reached; i++) {
  reached = await inB();
  if (!reached) await sleep(100);
}
check("demo: it reaches a tab already open", reached);
await b.open(`${ORIGIN}/demo/`);
check("demo: still there after a reload", (await inB()) && (await b.ev("window.opendox.view.fontFamilyNames.includes('Demo Serif')")));
check("demo: no errors in either tab", a.errors.length === 0 && b.errors.length === 0, [...a.errors, ...b.errors].join(" | "));

await a.ev(`new Promise((r) => { const q = indexedDB.deleteDatabase("opendox-demo-fonts"); q.onsuccess = q.onerror = q.onblocked = () => r(); })`);
a.close();
b.close();
chrome.kill();
console.log(failures ? `${failures} check(s) failed` : "ALL PASSED");
process.exit(failures ? 1 : 0);
