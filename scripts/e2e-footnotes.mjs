// End-to-end check for footnotes: Ctrl+Alt+F and the toolbar button, the note at the foot of
// the page in smaller text, numbering by reference order, clicking a reference number to reach
// its note and the note's number to go back, deleting and undoing, and both exports.
//
// Needs `npm run serve` running. Usage: node scripts/e2e-footnotes.mjs [screenshot.png]
// Set CHROME to the browser binary if it isn't at the default Windows path. The PDF check
// runs `pdftotext` (poppler, shipped with Git for Windows); set PDFTOTEXT if it isn't on PATH.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

const OUT = process.argv[2];
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=9343",
  "--window-size=1000,1000",
  "--user-data-dir=" + process.env.TEMP + "/opendox-footnotes-profile",
  "about:blank",
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
// Up to 30 s: a cold start on a CI machine takes more than 10.
for (let i = 0; i < 150 && !targets?.some((t) => t.type === "page"); i++) {
  await sleep(200);
  targets = await fetch("http://127.0.0.1:9343/json").then((r) => r.json()).catch(() => null);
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

const ALT = 1;
const CTRL = 2;
const KEYS = { f: [70, "KeyF"], z: [90, "KeyZ"], Backspace: [8, "Backspace"] };
async function key(k, modifiers = 0) {
  const [code, physical] = KEYS[k];
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code: physical, windowsVirtualKeyCode: code, modifiers });
  await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: physical, windowsVirtualKeyCode: code, modifiers });
}
async function click(x, y) {
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
  // Separate clicks at one spot must not count as a double-click.
  await sleep(600);
}
const type = (text) => send("Input.insertText", { text });
/** Client coordinates of caret position `pos`, scrolled into view if hidden; `dx` in points. */
const clientOf = (pos, dx = 0) =>
  ev(`(() => { const {editor, view} = window.opendox; const r = editor.caret_rect(${pos}, false);
    const k = view.renderer.cssPerPt;
    const top = document.querySelector('header').getBoundingClientRect().bottom;
    let page = view.renderer.pages[r[0]].getBoundingClientRect(); const cy = page.top + (r[2] + r[3]) / 2 * k;
    if (cy < top + 8 || cy > innerHeight - 8) { scrollBy(0, cy - (top + innerHeight) / 2); page = view.renderer.pages[r[0]].getBoundingClientRect(); }
    return [page.left + (r[1] + ${dx}) * k, page.top + (r[2] + r[3]) / 2 * k]; })()`);
const caret = () => ev("window.opendox.view.selection.focus");
const select = (a, b) =>
  ev(`(() => { const v = window.opendox.view; v.anchor = ${a}; v.focus = ${b}; v.focusEditor(); v.relayout(); })()`);
const fmt = () => ev("window.opendox.view.formatState()");
const count = () => ev("window.opendox.editor.footnote_count()");
const rect = (pos, upstream = false) => ev(`Array.from(window.opendox.editor.caret_rect(${pos}, ${upstream}))`);
const posOf = (s) =>
  ev(`(() => { const e = window.opendox.editor; const want = ${JSON.stringify(s)};
    for (let p = 0; p <= e.len(); p++) { const [a, b] = e.paragraph_range(p); if (e.slice(a, b) === want) return a; }
    return -1; })()`);
/** Glyphs on page `p` as `{ y, size }`. */
const glyphs = (p) =>
  ev(`(() => { const e = window.opendox.editor; e.layout(); const g = e.page_glyphs(${p}); const out = [];
    for (let i = 0; i < g.length; i += 7) out.push({ x: g[i + 3], y: g[i + 4], size: g[i + 5] }); return out; })()`);
const disabled = (sel) => ev(`document.querySelector(${JSON.stringify(sel)}).disabled`);

await send("Page.navigate", { url: "http://127.0.0.1:5174/demo/" });
for (let i = 0; i < 100 && !(await ev("document.body?.dataset.ready === 'true'")); i++) await sleep(100);

// 1. Ctrl+Alt+F at the end of "Section 2" adds a reference and moves the caret into its note.
const s2 = await posOf("Section 2");
const ref = s2 + "Section 2".length;
await select(ref, ref);
check("the button is enabled in body text", !(await disabled("#insert-footnote")));
await key("f", CTRL | ALT);
check("Ctrl+Alt+F adds a footnote", (await count()) === 1, String(await count()));
const note = await caret();
check("the caret is in the note", (await fmt()).region === "footnote", (await fmt()).region);
check("the caret is at the note's start", (await ev(`window.opendox.editor.footnote_near(${ref + 1})`)) === note);
check("the button is disabled in a note", await disabled("#insert-footnote"));

// 2. The note sits at the foot of the reference's page, in 10 pt text under the body.
await type("A footnote with some words.");
const [refPage] = await rect(ref);
const noteRect = await rect(note);
check("the note is on the reference's page", noteRect[0] === refPage, JSON.stringify(noteRect));
check("…near the bottom margin", noteRect[3] > 792 - 72 - 40 && noteRect[3] <= 792 - 72 + 1, JSON.stringify(noteRect));
const page = await glyphs(refPage);
const noteGlyphs = page.filter((g) => g.y > noteRect[2] && g.y <= noteRect[3] + 1);
check("note text is 10 pt", noteGlyphs.filter((g) => g.size === 10).length === "A footnote with some words.".length,
  JSON.stringify(noteGlyphs.map((g) => g.size)));
check("the note's number is raised and small", noteGlyphs.some((g) => g.size < 10));
// The reference is the glyph between the carets before and after it; the heading's own text
// is the glyph just before.
const refRect = await rect(ref);
const refEnd = await rect(ref + 1, true);
const inLine = page.filter((g) => g.y > refRect[2] && g.y <= refRect[3]);
const refGlyph = inLine.find((g) => g.x >= refRect[1] - 0.5 && g.x < refEnd[1]);
const textGlyph = inLine.filter((g) => g.x < refRect[1] - 0.5).at(-1);
check("the reference number is drawn smaller than its text", refGlyph && textGlyph && refGlyph.size < textGlyph.size * 0.7,
  JSON.stringify([refGlyph, textGlyph]));
check("…and raised above the text's baseline", refGlyph && textGlyph && refGlyph.y < textGlyph.y - 3, JSON.stringify([refGlyph, textGlyph]));

// 3. Clicking the note's number goes back to the reference; clicking the reference to the note.
let [x, y] = await clientOf(note, -5.5);
await click(x, y);
check("clicking the note's number returns to the reference", (await caret()) === ref + 1, String(await caret()));
const visible = () =>
  ev(`(() => { const c = document.querySelector('.opendox-caret'); if (!c) return false; const r = c.getBoundingClientRect();
    const top = document.querySelector('header').getBoundingClientRect().bottom; return r.top >= top && r.bottom <= innerHeight; })()`);
check("…and scrolls it into view", await visible());
const after = await rect(ref + 1, true);
[x, y] = await clientOf(ref, (after[1] - refRect[1]) / 2);
await click(x, y);
check("clicking the reference number opens the note", (await caret()) === note, String(await caret()));
check("…and scrolls the note into view", await visible());
// Just past the number, a click places the caret as usual.
[x, y] = await clientOf(ref - 3);
await click(x, y);
check("a click elsewhere on the line doesn't jump", (await fmt()).region === "body");

// 4. The toolbar button adds a note before the first: it becomes note 1.
const s1 = await posOf("Section 1");
const earlier = s1 + "Section 1".length;
await select(earlier, earlier);
await ev(`document.getElementById('insert-footnote').click()`);
check("the button adds a footnote", (await count()) === 2);
const first = await caret();
check("…numbered first, by reference order", (await ev(`window.opendox.editor.footnote_reference(${first})`)) === earlier + 1);
await type("Earlier note.");

// 5. Backspace after a reference deletes it and its note; undo brings both back.
const refNow = (await ev(`window.opendox.editor.footnote_reference(${await ev(`window.opendox.editor.footnote_near(${ref + 2})`)})`)) - 1;
await select(refNow + 1, refNow + 1);
await key("Backspace");
check("Backspace deletes the reference and its note", (await count()) === 1, String(await count()));
await key("z", CTRL);
check("undo brings the note back", (await count()) === 2, String(await count()));
const back = await ev(`window.opendox.editor.footnote_near(${refNow + 1})`);
check("…with its text", back !== undefined && (await ev(`(() => { const e = window.opendox.editor; const [a, b] = e.paragraph_range(${back}); return e.slice(a, b); })()`)) === "A footnote with some words.");

// 6. Footnotes can't go in the header.
await ev(`window.opendox.view.setMargin('header', true)`);
check("no footnotes in the header", !(await ev("window.opendox.view.insertFootnote()")) && (await count()) === 2);
await ev(`window.opendox.view.setMargin('header', false)`);

// 7. Exports: the .docx has Word footnotes, the PDF draws the notes.
const parts = await ev(`(async () => {
  const bytes = window.opendox.editor.export_docx("");
  const dv = new DataView(bytes.buffer, bytes.byteOffset); let pos = 0; const out = {};
  while (dv.getUint32(pos, true) === 0x04034b50) {
    const method = dv.getUint16(pos + 8, true), size = dv.getUint32(pos + 18, true);
    const nameLen = dv.getUint16(pos + 26, true), extra = dv.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const start = pos + 30 + nameLen + extra; const data = bytes.subarray(start, start + size);
    if (name === "word/footnotes.xml" || name === "word/document.xml") {
      out[name] = method === 0 ? new TextDecoder().decode(data)
        : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
    }
    pos = start + size;
  }
  return out; })()`);
const notesXml = parts["word/footnotes.xml"] ?? "";
check(".docx footnotes part", notesXml.includes("A footnote with some words.") && notesXml.includes("Earlier note."));
check(".docx references in order", (parts["word/document.xml"] ?? "").indexOf('w:footnoteReference w:id="1"') <
  (parts["word/document.xml"] ?? "").indexOf('w:footnoteReference w:id="2"'));
const pdf = await ev(`Array.from(window.opendox.editor.export_pdf(""))`);
const pdfPath = process.env.TEMP + "/opendox-footnotes.pdf";
writeFileSync(pdfPath, Buffer.from(pdf));
const text = spawnSync(process.env.PDFTOTEXT ?? "pdftotext", ["-enc", "UTF-8", pdfPath, "-"], { encoding: "utf8" });
if (text.error) {
  check("PDF text (pdftotext)", false, `pdftotext not found: ${text.error.message}`);
} else {
  check("PDF has the notes' text", text.stdout.includes("A footnote with some words.") && text.stdout.includes("Earlier note."));
}

if (OUT) {
  await ev(`(() => { const {editor: e, view: v} = window.opendox; e.layout();
    const r = e.caret_rect(e.footnote_near(${earlier + 1}), false);
    v.renderer.pages[r[0]].scrollIntoView({ block: "end" }); v.renderer.paintAll(); })()`);
  await sleep(500);
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(OUT, Buffer.from(shot.result.data, "base64"));
}

console.log(failures ? `${failures} FAILED` : "ALL PASSED");
ws.close();
chrome.kill();
process.exit(failures ? 1 : 0);
