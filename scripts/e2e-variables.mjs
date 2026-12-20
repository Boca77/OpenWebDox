// End-to-end check for variables: inserting one as a pill sized to its name, a click on it
// selecting it and telling the app, the caret stepping over it and Backspace removing it whole,
// a selection or every place a text is written turned into one (one undo step each), renaming
// and removing all of a name, copy and paste, the screen-reader copy, blank lines in both
// exports, and the filled-in preview (values tinted, read-only, clicks, plain exports).
//
// Needs `npm run serve` running. Usage: node scripts/e2e-variables.mjs [screenshot.png]
// Set CHROME to the browser binary if it isn't at the default Windows path. The PDF check
// runs `pdftotext` (poppler, shipped with Git for Windows); set PDFTOTEXT if it isn't on PATH.
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const OUT = process.argv[2];
const TEMP = process.env.TEMP ?? tmpdir();
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=9351",
  "--window-size=1000,1000",
  "--user-data-dir=" + TEMP + "/opendox-variables-profile",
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
const KEYS = { z: [90, "KeyZ"], Backspace: [8, "Backspace"], ArrowRight: [39, "ArrowRight"] };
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
const sel = () => ev("(() => { const s = window.opendox.view.selection; return [s.anchor, s.focus]; })()");
const select = (a, b) =>
  ev(`(() => { const v = window.opendox.view; v.anchor = ${a}; v.focus = ${b}; v.focusEditor(); v.relayout(); })()`);
const vars = () => ev("window.opendox.view.variables()");
const text = () => ev("window.opendox.editor.text()");
const posOf = (s) =>
  ev(`(() => { const e = window.opendox.editor; const want = ${JSON.stringify(s)};
    for (let p = 0; p <= e.len(); p++) { const [a, b] = e.paragraph_range(p); if (e.slice(a, b) === want) return a; }
    return -1; })()`);
/** Decorations of `kind` on the page holding `pos`, in client pixels (scrolled into view). */
const decorations = (pos, kind) =>
  ev(`(() => { const {editor: e, view: v} = window.opendox; e.layout(); const r = e.caret_rect(${pos}, false);
    const k = v.renderer.cssPerPt; const top = document.querySelector('header').getBoundingClientRect().bottom;
    let page = v.renderer.pages[r[0]].getBoundingClientRect(); const cy = page.top + (r[2] + r[3]) / 2 * k;
    if (cy < top + 8 || cy > innerHeight - 8) { scrollBy(0, cy - (top + innerHeight) / 2); page = v.renderer.pages[r[0]].getBoundingClientRect(); }
    const d = e.page_decorations(r[0]); const out = [];
    for (let i = 0; i < d.length; i += 6) if (d[i] === ${kind})
      out.push({ x: page.left + d[i + 1] * k, y: page.top + d[i + 2] * k, w: d[i + 3] * k, h: d[i + 4] * k, color: d[i + 5] });
    return out; })()`);
/** The pill of the variable at `pos`. */
const pillOf = async (pos) => {
  const caret = await ev(`(() => { const {editor: e, view: v} = window.opendox; const r = e.caret_rect(${pos}, false);
    const p = v.renderer.pages[r[0]].getBoundingClientRect(); return p.left + r[1] * v.renderer.cssPerPt; })()`);
  const pills = await decorations(pos, 3);
  return pills.find((p) => Math.abs(p.x - caret) < 2);
};
const copy = () =>
  ev(`(() => { const dt = new DataTransfer(); const ev = new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true });
    document.querySelector('.opendox-input').dispatchEvent(ev); return { text: dt.getData('text/plain'), html: dt.getData('text/html') }; })()`);
const paste = (html, plain = "") =>
  ev(`(() => { const dt = new DataTransfer(); dt.setData('text/html', ${JSON.stringify(html)}); dt.setData('text/plain', ${JSON.stringify(plain)});
    document.querySelector('.opendox-input').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
/** `word/document.xml` of the .docx export. */
const docxXml = () =>
  ev(`(async () => {
    const bytes = window.opendox.editor.export_docx("");
    const dv = new DataView(bytes.buffer, bytes.byteOffset); let pos = 0;
    while (dv.getUint32(pos, true) === 0x04034b50) {
      const method = dv.getUint16(pos + 8, true), size = dv.getUint32(pos + 18, true);
      const nameLen = dv.getUint16(pos + 26, true), extra = dv.getUint16(pos + 28, true);
      const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
      const start = pos + 30 + nameLen + extra; const data = bytes.subarray(start, start + size);
      if (name === "word/document.xml") return method === 0 ? new TextDecoder().decode(data)
        : await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).text();
      pos = start + size;
    }
    return ""; })()`);
const pdfText = async (name) => {
  const pdf = await ev(`Array.from(window.opendox.editor.export_pdf(""))`);
  const path = TEMP + "/" + name;
  writeFileSync(path, Buffer.from(pdf));
  const out = spawnSync(process.env.PDFTOTEXT ?? "pdftotext", ["-enc", "UTF-8", path, "-"], { encoding: "utf8" });
  return out.error ? null : out.stdout;
};

await send("Page.navigate", { url: "http://127.0.0.1:5174/demo/?lang=en" });
for (let i = 0; i < 100 && !(await ev("document.body?.dataset.ready === 'true'")); i++) await sleep(100);
await ev(`(() => { window.clicks = []; window.edits = 0; const v = window.opendox.view;
  v.on("variable", (c) => window.clicks.push({ name: c.name, pos: c.pos, preview: c.preview, x: c.rect.x, y: c.rect.y, w: c.rect.width, h: c.rect.height }));
  v.on("edit", () => window.edits++); })()`);

// 1. A variable at the caret: one placeholder, drawn as a pill sized to its name, selected.
const s2 = await posOf("Section 2");
const plainEnd = await ev(`Array.from(window.opendox.editor.caret_rect(${s2 + 9}, false))[1]`);
await select(s2, s2);
await ev(`window.opendox.view.insertVariable("Client name")`);
check("insertVariable adds one", JSON.stringify(await vars()) === JSON.stringify([{ name: "Client name", pos: s2 }]),
  JSON.stringify(await vars()));
check("…and selects it", JSON.stringify(await sel()) === JSON.stringify([s2, s2 + 1]), JSON.stringify(await sel()));
let pill = await pillOf(s2);
check("it's drawn as a pill", !!pill && pill.w > 40 && pill.h > 8, JSON.stringify(pill));
const movedEnd = await ev(`Array.from(window.opendox.editor.caret_rect(${s2 + 10}, false))[1]`);
const k = await ev("window.opendox.view.renderer.cssPerPt");
check("the text after it moves by the pill's width", pill && Math.abs((movedEnd - plainEnd) * k - pill.w) < 1,
  JSON.stringify([movedEnd, plainEnd, pill?.w]));

// 2. A click on the pill selects it and tells the app where it is.
await select(0, 0);
await click(pill.x + pill.w / 2, pill.y + pill.h / 2);
const c0 = (await ev("window.clicks"))[0];
check("clicking the pill fires 'variable'", c0?.name === "Client name" && c0.pos === s2 && !c0.preview, JSON.stringify(c0));
check("…with the pill's place on screen", c0 && Math.abs(c0.x - pill.x) < 1.5 && Math.abs(c0.w - pill.w) < 1.5,
  JSON.stringify([c0, pill]));
check("…and selects the variable", JSON.stringify(await sel()) === JSON.stringify([s2, s2 + 1]), JSON.stringify(await sel()));

// 3. The caret steps over it; Backspace removes it whole and undo brings it back.
await select(s2, s2);
await key("ArrowRight");
check("ArrowRight steps over it", (await sel())[1] === s2 + 1, JSON.stringify(await sel()));
await key("Backspace");
check("Backspace removes it whole", (await vars()).length === 0 && (await text()).includes("Section 2"));
await key("z", CTRL);
check("undo brings it back", (await vars()).length === 1);

// 4. Selected text becomes a variable in one step, and one undo gives the text back.
const word = s2 + 1;
await select(word, word + "Section".length);
await ev(`window.opendox.view.insertVariable("Heading")`);
let list = await vars();
check("the selection becomes a variable", list.length === 2 && list[1].name === "Heading" && list[1].pos === word,
  JSON.stringify(list));
check("…and the text is gone", !(await ev(`window.opendox.editor.slice(${s2}, ${s2 + 6})`)).includes("Section"));
await key("z", CTRL);
check("one undo gives the text back", (await vars()).length === 1 &&
  (await ev(`window.opendox.editor.slice(${word}, ${word + 7})`)) === "Section");

// 5. Every place a text is written, as one step.
await select(s2 + 10, s2 + 10);
await ev(`window.opendox.view.insertText(" for Marko, signed by Marko")`);
check("findText finds both", (await ev(`window.opendox.view.findText("Marko").length`)) === 2);
check("textToVariable swaps both", (await ev(`window.opendox.view.textToVariable("Marko", "Person")`)) === 2 &&
  (await vars()).filter((v) => v.name === "Person").length === 2);
await key("z", CTRL);
check("one undo brings every place back", (await ev(`window.opendox.view.findText("Marko").length`)) === 2 &&
  (await vars()).length === 1);

// 6. Renaming every one of a name (case and spacing ignored) widens the pill; removing takes them all.
pill = await pillOf(s2);
check("renameVariable", (await ev(`window.opendox.view.renameVariable("client  NAME", "Client's full legal name")`)) === 1);
const wider = await pillOf(s2);
check("…and the pill grows with the name", wider && wider.w > pill.w * 1.5, JSON.stringify([pill?.w, wider?.w]));
check("removeVariable", (await ev(`window.opendox.view.removeVariable("client's full legal name")`)) === 1 &&
  (await vars()).length === 0);

// 7. Copy and paste keep variables (between opendox documents).
await select(s2, s2);
await ev(`window.opendox.view.insertVariable("Client name")`);
await select(s2, s2 + 5);
const clip = await copy();
const end = await ev("window.opendox.editor.len()");
await select(end, end);
await paste(clip.html, clip.text);
list = await vars();
check("paste keeps the variable", list.length === 2 && list.every((v) => v.name === "Client name"), JSON.stringify(list));
await key("z", CTRL);

// 8. Screen readers: spoken by name, and named in the hidden copy.
check("speech names it", (await ev(`window.opendox.editor.speech_parts(${s2}, ${s2 + 1})`)) === '[{"var":"Client name"}]');
await sleep(600);
check("the hidden copy names it", await ev(`!!document.querySelector('.opendox-a11y [aria-label="variable, Client name"]')`));

// 9. Downloads write it as a blank line.
let xml = await docxXml();
check(".docx: a blank line", xml.includes("________") && !xml.includes("Client name"));
let pdf = await pdfText("opendox-variables.pdf");
if (pdf === null) check("PDF text (pdftotext)", false, "pdftotext not found");
else check("PDF: a blank line", pdf.includes("________") && !pdf.includes("Client name"));
check("…and the document keeps its variable", (await vars()).length === 1 && !!(await pillOf(s2)));

// 10. The preview: values filled in and tinted, read-only, no edits, clicks name the variable.
const editsBefore = await ev("window.edits");
await ev(`window.opendox.view.fillPreview({ "client NAME": "Marko Petrovski" })`);
check("the preview fills the value in", (await text()).includes("Marko PetrovskiSection 2"), JSON.stringify((await text()).slice(s2 - 5, s2 + 30)));
check("…read-only", await ev("window.opendox.view.readOnly"));
check("…with no edit", (await ev("window.edits")) === editsBefore);
const tints = await decorations(s2, 0);
check("…the value tinted", tints.length >= 1, JSON.stringify(tints));
const tint = tints[0];
await click(tint.x + tint.w / 2, tint.y + tint.h / 2);
const c1 = (await ev("window.clicks")).at(-1);
check("a click on the value names its variable", c1?.preview === true && c1.name === "Client name", JSON.stringify(c1));
xml = await docxXml();
check(".docx of the preview has the value", xml.includes("Marko Petrovski") && !xml.includes("________"));
pdf = await pdfText("opendox-variables-filled.pdf");
if (pdf !== null) check("PDF of the preview has the value", pdf.includes("Marko Petrovski"));
await ev(`window.opendox.view.setActiveVariable("Client name")`);
const strong = await decorations(s2, 0);
check("the active variable's values are tinted more strongly", strong[0] && strong[0].color !== tint.color,
  JSON.stringify([tint.color, strong[0]?.color]));
await ev(`window.opendox.view.fillPreview({})`);
check("an empty value is a blank line", (await text()).includes("________Section 2"));
if (OUT) {
  await ev(`window.opendox.view.fillPreview({ "Client name": "Marko Petrovski" })`);
  await ev(`window.opendox.view.renderer.paintAll()`);
  await sleep(500);
}
const shot = OUT ? await send("Page.captureScreenshot", { format: "png" }) : null;
await ev(`window.opendox.view.endPreview()`);
check("endPreview gives the variable back, editable", (await vars()).length === 1 && !(await ev("window.opendox.view.readOnly")));
check("…and still no edit", (await ev("window.edits")) === editsBefore);

if (shot) writeFileSync(OUT, Buffer.from(shot.result.data, "base64"));

console.log(failures ? `${failures} FAILED` : "ALL PASSED");
ws.close();
chrome.kill();
process.exit(failures ? 1 : 0);
