// End-to-end check for the editor package's own Toolbar with its default look, on
// demo/minimal.html (the other suites drive the same class through the demo's styling):
// closed panels are hidden, each opens inside the window and closes, controls act on the text
// and follow the caret, view-only locks and unlocks them, two toolbars can share a page, and
// destroy() cleans up.
//
// Needs `npm run serve` running. Usage: node scripts/e2e-toolbar.mjs [screenshot.png]
// Set CHROME to the browser binary if it isn't at the default Windows path.
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

const OUT = process.argv[2];
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=9351",
  "--window-size=1200,900",
  "--user-data-dir=" + process.env.TEMP + "/opendox-toolbar-profile",
  "about:blank",
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
// Up to 30 s: a cold start on a CI machine takes more than 10.
for (let i = 0; i < 150 && !targets?.some((t) => t.type === "page"); i++) {
  await sleep(200);
  targets = await fetch("http://127.0.0.1:9351/json").then((r) => r.json()).catch(() => null);
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0;
const pending = new Map();
ws.addEventListener("message", (e) => {
  const m = JSON.parse(e.data);
  if (pending.has(m.id)) pending.get(m.id)(m);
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

let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
  if (!ok) failures++;
};

async function clickOn(expr) {
  const [x, y] = await ev(`(() => { const r = (${expr}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  await sleep(100);
}
async function key(k, code, physical, modifiers = 0) {
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: physical, windowsVirtualKeyCode: code, modifiers });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: physical, windowsVirtualKeyCode: code, modifiers });
  await sleep(50);
}
const control = (name) => `window.opendox.toolbar.control(${JSON.stringify(name)})`;
const fmt = () => ev("window.opendox.view.formatState()");
const visible = (name) => ev(`${control(name)}.getClientRects().length > 0`);
const select = (a, b) => ev(`(() => { window.opendox.view.setSelection(${a}, ${b}); window.opendox.view.focusEditor(); })()`);
const PANELS = [
  ["color-trigger", "color-panel"],
  ["highlight-trigger", "color-panel"],
  ["link-trigger", "link-panel"],
  ["spacing-trigger", "spacing-panel"],
  ["insert-table", "picker"],
  ["margins-trigger", "margins-panel"],
];

await send("Page.navigate", { url: "http://127.0.0.1:5174/demo/minimal.html" });
for (let i = 0; i < 100 && !(await ev("document.body?.dataset.ready === 'true'")); i++) await sleep(100);

// 1. Panels.
for (const name of new Set(PANELS.map(([, p]) => p))) check(`${name} starts hidden`, !(await visible(name)));
for (const [trigger, panel] of PANELS) {
  await clickOn(control(trigger));
  check(`${trigger} opens its panel`, await visible(panel));
  const box = await ev(`(() => { const r = ${control(panel)}.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, document.documentElement.clientWidth, innerHeight]; })()`);
  check("…inside the window", box[0] >= 0 && box[1] >= 0 && box[2] <= box[4] && box[3] <= box[5], JSON.stringify(box));
  check("…and says so", (await ev(`${control(trigger)}.getAttribute("aria-expanded")`)) === "true");
  const open = await ev(`document.querySelectorAll(".opendox-tb-popover:not([hidden])").length`);
  check("…alone", open === 1, String(open));
  await key("Escape", 27, "Escape");
  check("Escape closes it", !(await visible(panel)));
}

// 2. Controls act on the text and follow the caret.
await select(0, 4);
await clickOn(control("bold"));
check("Bold makes the selection bold", (await fmt()).bold);
check("…and shows pressed", (await ev(`${control("bold")}.getAttribute("aria-pressed")`)) === "true");
check("…and typing stays in the document", await ev(`document.activeElement.classList.contains("opendox-input")`));
await select(7, 7);
check("…and follows the caret out of it", (await ev(`${control("bold")}.getAttribute("aria-pressed")`)) === "false");
await ev(`(() => { const s = ${control("para-style")}; s.value = "h1"; s.dispatchEvent(new Event("change")); })()`);
check("the style menu sets a heading", (await fmt()).style === "h1", (await fmt()).style);
check("…and the size menu shows its size", (await ev(`${control("font-size")}.value`)) === String((await fmt()).size));
await select(0, 4);
await key("k", 75, "KeyK", 2);
check("Ctrl+K opens the link editor", await visible("link-panel"));
await send("Input.insertText", { text: "https://opendox.test" });
await clickOn(control("link-apply"));
check("…and applies the link", (await fmt()).link === "https://opendox.test", String((await fmt()).link));
check("out of the box: Comment, Page setup, Open, Download, zoom",
  await ev(`["comment-trigger", "page-setup-trigger", "open-docx", "download-trigger", "zoom"].every((n) => window.opendox.toolbar.control(n) !== undefined)`));
check("parts switched off leave no buttons", await ev(`(async () => {
  const { createEditor } = await import("/packages/editor/dist/engine.js");
  const host = document.createElement("div");
  document.body.append(host);
  const made = await createEditor(host, { comments: false, pageSetup: false, files: false, zoom: false, fontLibrary: false, text: "x" });
  const gone = ["comment-trigger", "page-setup-trigger", "open-docx", "download-trigger", "zoom", "font-add"].every((n) => made.toolbar.control(n) === undefined);
  made.destroy();
  host.remove();
  return gone;
})()`));
check("the floating outline counts its room from the editor's area, not the window", await ev(`(async () => {
  const { createEditor } = await import("/packages/editor/dist/engine.js");
  // An app's sidebar: the editor's area starts 300px in, and is just wide enough for the page.
  const area = document.createElement("div");
  area.style.cssText = "position:absolute;top:0;left:300px;width:900px;background:#fff;z-index:10";
  const host = document.createElement("div");
  area.append(host);
  document.body.append(area);
  const made = await createEditor(host, { toolbar: false, text: "Heading" });
  made.view.setParagraphStyle("h1");
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const page = made.view.renderer.pages[0].getBoundingClientRect();
  const room = page.left - 300;
  const hidden = made.outline.element.hidden;
  made.destroy();
  area.remove();
  // Under 248px (200 wide, 24 either side): it hides rather than sit under the sidebar.
  return room < 248 && hidden;
})()`));
check("an editor put in the page after it's made still gets its comments and outline", await ev(`(async () => {
  const { createEditor } = await import("/packages/editor/dist/engine.js");
  const host = document.createElement("div");
  const made = await createEditor(host, { toolbar: false, text: "x" });
  const before = Boolean(made.comments.element.parentNode || made.outline.element.parentNode);
  document.body.append(host);
  made.view.relayout();
  const after = made.comments.element.previousElementSibling === host && made.outline.element.nextElementSibling === host;
  made.destroy();
  host.remove();
  return !before && after;
})()`));

// 3. View-only locks every control, and editable again unlocks them.
await ev("window.opendox.view.setReadOnly(true)");
check("view-only disables every editing control", await ev(`[...document.querySelectorAll("#toolbar button, #toolbar select")].every((b) => b.disabled === !("viewOnly" in b.dataset))`));
check("…leaving Download and zoom", await ev(`["download-trigger", "zoom"].every((n) => !window.opendox.toolbar.control(n).disabled)`));
await ev("window.opendox.view.setReadOnly(false)");
check("editable again enables them", await ev(`["bold", "para-style", "insert-table", "insert-image"].every((n) => !window.opendox.toolbar.control(n).disabled)`));

// 4. A second toolbar on the page: no duplicate ids, both in step, and destroy() cleans up.
await ev(`(async () => { const { Toolbar } = await import("/packages/editor/dist/index.js");
  const host = document.createElement("div"); host.id = "second"; document.body.prepend(host);
  window.second = new Toolbar(window.opendox.view, host); })()`);
check("no duplicate ids", await ev(`(() => { const ids = [...document.querySelectorAll("[id]")].map((e) => e.id); return new Set(ids).size === ids.length; })()`));
await ev("window.opendox.view.toggleItalic()");
check("both toolbars follow the document", await ev(`[window.opendox.toolbar, window.second].every((t) => t.control("italic").getAttribute("aria-pressed") === String(window.opendox.view.formatState().italic))`));
await ev("window.second.destroy()");
check("destroy empties its element", await ev(`document.getElementById("second").childElementCount === 0`));
await ev("window.opendox.view.toggleItalic()");
check("…and the other keeps working", await ev(`window.opendox.toolbar.control("italic").getAttribute("aria-pressed") === String(window.opendox.view.formatState().italic)`));
check("…with Ctrl+K still its own", await ev("typeof window.opendox.view.onLinkRequest === 'function'"));

// 5. The page counter wears the default look: a box, hidden until the pages scroll.
check("page counter has the default look, hidden at rest", await ev(`(() => {
  const c = document.querySelector(".opendox-page-counter"); if (!c) return false; const s = getComputedStyle(c);
  return s.position === "fixed" && s.opacity === "0" && s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.borderRadius !== "0px" && c.getAttribute("aria-hidden") === "true"; })()`));

if (OUT) {
  await ev(`document.getElementById("second").remove()`);
  await clickOn(control("color-trigger"));
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(OUT, Buffer.from(shot.result.data, "base64"));
}

console.log(failures ? `${failures} FAILED` : "ALL PASSED");
ws.close();
chrome.kill();
process.exit(failures ? 1 : 0);
