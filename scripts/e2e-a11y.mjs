// End-to-end check for the screen-reader layer: the hidden copy of the document (what it
// holds, what the browser's accessibility tree makes of it, that it follows edits and that
// activating a paragraph moves the caret), and what is spoken as the caret moves, text is
// selected or deleted and formats change. Also the Macedonian phrases and `destroy()`.
//
// This checks what screen readers are given, not what one says: no screen reader runs here.
//
// Needs `npm run serve` running. Usage: node scripts/e2e-a11y.mjs
// Set CHROME to the browser binary if it isn't at the default Windows path.
import { spawn } from "node:child_process";

const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=9351",
  "--window-size=1000,1000",
  "--force-renderer-accessibility",
  "--user-data-dir=" + process.env.TEMP + "/opendox-a11y-profile",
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

const CTRL = 2;
const SHIFT = 8;
const KEYS = {
  Enter: [13, "Enter"], ArrowLeft: [37, "ArrowLeft"], ArrowRight: [39, "ArrowRight"],
  ArrowUp: [38, "ArrowUp"], ArrowDown: [40, "ArrowDown"], Home: [36, "Home"], End: [35, "End"],
  Backspace: [8, "Backspace"], Delete: [46, "Delete"], Tab: [9, "Tab"],
  b: [66, "KeyB"], z: [90, "KeyZ"], e: [69, "KeyE"], 8: [56, "Digit8"],
};
async function key(k, modifiers = 0) {
  const [code, physical] = KEYS[k];
  const text = k === "Enter" ? { type: "keyDown", text: "\r" } : { type: "rawKeyDown" };
  await send("Input.dispatchKeyEvent", { ...text, key: k, code: physical, windowsVirtualKeyCode: code, modifiers });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: physical, windowsVirtualKeyCode: code, modifiers });
}
/** What the live region says now. */
const said = () => ev("document.querySelector('.opendox-a11y[aria-live]').textContent.replace(/\\u00a0$/, '')");
const caret = () => ev("window.opendox.view.selection.focus");
const posOf = (s) =>
  ev(`(() => { const e = window.opendox.editor; const want = ${JSON.stringify(s)};
    for (let p = 0; p <= e.len(); p++) { const [a, b] = e.paragraph_range(p); if (e.slice(a, b) === want) return a; }
    return -1; })()`);
const goTo = (pos) => ev(`window.opendox.view.setSelection(${pos}, ${pos}); window.opendox.view.focusEditor()`);
/** The hidden copy, rebuilt now. */
const mirror = () => ev("(() => { window.opendox.view.screenReader.update(); return document.querySelector('.opendox-a11y[role=document]').innerHTML; })()");

await send("Page.navigate", { url: "http://127.0.0.1:5174/demo/?lang=en" });
for (let i = 0; i < 100 && !(await ev("document.body?.dataset.ready === 'true'")); i++) await sleep(100);

// A small document with one of everything, written through the view's public API.
await ev(`(() => {
  const { view, editor } = window.opendox;
  view.setSelection(0, editor.len());
  view.insertText("Report\\nSee the site for more.\\nFirst point\\nSecond point\\nAfter list");
  view.setSelection(0, editor.len()); view.setParagraphStyle("normal");
  const at = (s) => { for (let p = 0; p <= editor.len(); p++) { const [a, b] = editor.paragraph_range(p); if (editor.slice(a, b) === s) return a; } };
  view.setSelection(0, 0); view.setParagraphStyle("h1");
  const site = at("See the site for more.") + 8;
  view.setSelection(site, site + 4); view.setLink("https://example.com");
  view.setSelection(at("First point"), at("Second point")); view.setList("bullet");
  const after = at("After list") + 10;
  view.setSelection(after, after); view.insertText("\\n"); view.insertTable(2, 2);
  view.insertText("A1");
  editor.clear_history();
})()`);
const html = await mirror();
check("a heading", html.includes("<h1 data-p=\"\">Report</h1>"), html.slice(0, 200));
check("a link, as a link", /<span role="link" aria-description="https:\/\/example.com">site<\/span>/.test(html), html);
check("a bulleted list", /<ul><li data-p="">First point<\/li><li data-p="">Second point<\/li><\/ul>/.test(html), html);
check("a table with its text", /<table role="table"><tbody><tr><td><p data-p="">A1<\/p><\/td>/.test(html), html);
check("canvases are hidden from screen readers", await ev("[...document.querySelectorAll('#pages canvas')].every((c) => c.getAttribute('aria-hidden') === 'true')"));

// What the browser makes of it: the accessibility tree.
await send("Accessibility.enable");
const tree = (await send("Accessibility.getFullAXTree")).result.nodes;
const named = (role, name) => tree.some((n) => n.role?.value === role && (name === undefined || n.name?.value === name));
check("tree: the editing field has its name", named("textbox", "Document text"), tree.filter((n) => n.role?.value === "textbox").map((n) => n.name?.value).join("|"));
check("tree: the copy is a document", named("document", "Document contents"));
check("tree: heading", named("heading", "Report"));
check("tree: link", named("link", "site"));
check("tree: list items", tree.filter((n) => n.role?.value === "listitem").length >= 2);
check("tree: table cell", named("cell") || named("gridcell"));

// Speech while moving.
const first = await posOf("First point");
await goTo(first - 1);
await key("ArrowRight");
check("onto a list item: bullet and the character", (await said()) === "bullet, F", await said());
await key("ArrowRight");
check("a character", (await said()) === "i", await said());
await key("ArrowRight", CTRL);
check("Ctrl+Right: the word", (await said()) === "point", await said());
await key("End");
check("End of the paragraph: blank", (await said()) === "blank", await said());
await key("ArrowDown");
check("Down: the next item's line", (await said()) === "bullet, Second point", await said());
await key("ArrowDown");
check("Down out of the list: the line", (await said()) === "After list", await said());
await key("ArrowDown");
check("into the table: table, cell, its text", (await said()) === "table, 2 rows, 2 columns, row 1, column 1, A1", await said());
await key("Tab");
check("Tab: the next cell", (await said()) === "row 1, column 2, blank", await said());
await key("ArrowDown");
check("Down: the cell below", (await said()) === "row 2, column 2, blank", await said());
await goTo(await posOf("Report"));
check("back to the top: out of table, heading", (await ev("window.opendox.view.screenReader.readLine(), 1")) && (await said()) === "out of table, heading 1, Report", await said());
const site = (await posOf("See the site for more.")) + 8;
await goTo(site - 1);
await key("ArrowRight");
check("into a link", (await said()) === "link, s", await said());

// Selecting.
const r = await posOf("Report");
await goTo(r);
await key("ArrowRight", SHIFT);
check("Shift+Right: selected", (await said()) === "R selected", await said());
await key("ArrowRight", SHIFT | CTRL);
check("Shift+Ctrl+Right: the rest selected", (await said()) === "eport selected", await said());
await key("ArrowLeft", SHIFT);
check("Shift+Left: unselected", (await said()) === "t unselected", await said());
await key("ArrowRight");
check("collapsing: what was unselected, then the line", (await said()) === "Repor unselected, Report", await said());

// Deleting, formats, undo.
await goTo(r + 6);
await key("Backspace");
check("Backspace: the character", (await said()) === "t", await said());
await key("Backspace", CTRL);
check("Ctrl+Backspace: the word", (await said()) === "Repor deleted", await said());
await key("z", CTRL);
check("undo", (await said()).startsWith("Undone, "), await said());
await goTo(r);
await key("b", CTRL);
check("Ctrl+B at a caret: bold on", (await said()) === "bold on", await said());
await key("b", CTRL);
check("…and off", (await said()) === "bold off", await said());
await key("e", CTRL | SHIFT);
check("Ctrl+Shift+E: centred", (await said()) === "centred", await said());
await goTo((await posOf("After list")) + 10);
await key("8", CTRL | SHIFT);
check("Ctrl+Shift+8: bullet", (await said()) === "normal text, bullet", await said());
await key("Enter");
check("Enter in a list: the new item's bullet", (await said()) === "bullet", await said());

// The copy follows edits, keeping the blocks that didn't change.
await mirror();
const same = await ev(`(() => { window.__h1 = document.querySelector('.opendox-a11y[role=document] h1'); return !!window.__h1; })()`);
await goTo(await posOf("See the site for more."));
await ev("window.opendox.view.insertText('Please ')");
await sleep(700);
const after = await ev("document.querySelector('.opendox-a11y[role=document]').innerHTML");
check("the copy updates after an edit", after.includes("Please See the"), after.slice(0, 300));
check("…keeping unchanged blocks", same && (await ev("document.querySelector('.opendox-a11y[role=document] h1') === window.__h1")));

// Activating a paragraph in the copy (a screen reader's click) moves the caret there.
await ev("document.querySelectorAll('.opendox-a11y[role=document] li')[1].click()");
check("activating a list item puts the caret there", (await caret()) === (await posOf("Second point")), String(await caret()));

// View only.
await ev("window.opendox.view.setReadOnly(true)");
await key("Backspace");
check("view only: says so", (await said()) === "view only", await said());
check("view only: the field says read-only", (await ev("document.querySelector('.opendox-input').getAttribute('aria-readonly')")) === "true");
await ev("window.opendox.view.setReadOnly(false)");

// Cost on a long document (about 115 pages): the copy is rebuilt shortly after typing stops.
const cost = await ev(`(() => { const { editor, view } = window.opendox; const sr = view.screenReader;
  const para = "Some ordinary words that fill up a line of the page, more or less, and then some more of them. ";
  view.setSelection(editor.len(), editor.len());
  view.insertText(Array.from({ length: 3000 }, (_, i) => para.repeat(1 + (i % 3))).join("\\n"));
  let t = performance.now(); sr.update(); const first = performance.now() - t;
  view.insertText("x"); t = performance.now(); const s = editor.structure(); const structure = performance.now() - t;
  t = performance.now(); sr.update(); const again = performance.now() - t;
  return { first, structure, again, bytes: s.length, pages: view.renderer.pages.length }; })()`);
console.log(`      ${cost.pages} pages: first build ${cost.first.toFixed(0)} ms; after a keystroke ${cost.structure.toFixed(0)} ms to describe + ${(cost.again - cost.structure).toFixed(0)} ms to update (${(cost.bytes / 1e6).toFixed(1)} MB)`);
check("a long document's copy updates in under 100 ms", cost.again < 100, JSON.stringify(cost));

// destroy() leaves nothing behind.
const gone = await ev(`(async () => {
  const { EditorView } = await import("/packages/editor/dist/index.js");
  const host = document.createElement("div"); document.body.append(host);
  const v = new EditorView(window.opendox.editor, host);
  const had = host.querySelectorAll(".opendox-a11y, canvas, textarea").length;
  v.destroy(); window.opendox.editor.layout();
  return { had, left: host.children.length, cls: host.className };
})()`);
check("destroy removes pages, field and the copy", gone.had > 3 && gone.left === 0 && gone.cls === "", JSON.stringify(gone));

// Macedonian.
await send("Page.navigate", { url: "http://127.0.0.1:5174/demo/" });
for (let i = 0; i < 100 && !(await ev("document.body?.dataset.ready === 'true'")); i++) await sleep(100);
check("Macedonian: the field's name", (await ev("document.querySelector('.opendox-input').getAttribute('aria-label')")) === "Текст на документот");
await goTo(0);
await key("ArrowRight", SHIFT);
check("Macedonian: speech", (await said()).startsWith("избрано "), await said());

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
ws.close();
chrome.kill();
process.exit(failures ? 1 : 0);
