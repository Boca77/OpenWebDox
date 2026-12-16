// End-to-end check for opening Word files: a file Word made through the Open button, what it
// looks like in the editor, one undo bringing the old document back, the list of changes, and
// files that can't be opened.
//
// Needs `npm run serve` running. Usage: node scripts/e2e-import.mjs [screenshot.png]
// Set CHROME to the browser binary if it isn't at the default Windows path.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const OUT = process.argv[2];
const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, [
  "--headless=new",
  "--remote-debugging-port=9346",
  "--window-size=1000,1000",
  "--user-data-dir=" + process.env.TEMP + "/opendox-import-profile",
  "about:blank",
]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
// Up to 30 s: a cold start on a CI machine takes more than 10.
for (let i = 0; i < 150 && !targets?.some((t) => t.type === "page"); i++) {
  await sleep(200);
  targets = await fetch("http://127.0.0.1:9346/json").then((r) => r.json()).catch(() => null);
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


/** A ZIP with stored entries; the importer doesn't look at checksums. */
function zip(files) {
  const out = [];
  const directory = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt32LE(data.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from("PK\x03\x04", "latin1"), common, Buffer.from(name), data]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    directory.push(Buffer.from("PK\x01\x02", "latin1"), Buffer.from([20, 0]), common, tail, Buffer.from(name));
    out.push(local);
    at += local.length;
  }
  const entries = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", 0, "latin1");
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...out, entries, end]);
}

const dir = mkdtempSync(join(tmpdir(), "opendox-import-"));
const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const merged = join(dir, "merged.docx");
writeFileSync(
  merged,
  zip({
    "word/document.xml": `<w:document ${W}><w:body><w:p><w:ins><w:r><w:t>Tracked</w:t></w:r></w:ins></w:p><w:tbl><w:tblPr><w:tblBorders><w:top w:val="single"/></w:tblBorders></w:tblPr><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Wide</w:t></w:r></w:p></w:tc></w:tr></w:tbl><w:p/></w:body></w:document>`,
  }),
);
const notWord = join(dir, "notes.docx");
writeFileSync(notWord, "just text");
const old = join(dir, "old.docx");
writeFileSync(old, Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));

await send("Page.enable");
await send("DOM.enable");
await send("Page.navigate", { url: "http://127.0.0.1:5174/demo/?lang=en" });
for (let i = 0; i < 100 && !(await ev("!!window.opendox && document.querySelectorAll('canvas').length > 0")); i++) await sleep(100);
await sleep(500);

async function open(file) {
  const { root } = (await send("DOM.getDocument")).result;
  const { nodeId } = (await send("DOM.querySelector", { nodeId: root.nodeId, selector: "#open-file" })).result;
  await send("DOM.setFileInputFiles", { nodeId, files: [file] });
  await sleep(500);
}
const text = () => ev("window.opendox.editor.text()");
const toast = () => ev("document.querySelector('.toast')?.textContent ?? ''");

// 1. A file saved by Word: no changes needed, so only a short message.
check("open button", await ev("document.getElementById('open-docx').getAttribute('aria-label') === 'Open a Word file'"));
const before = await text();
await open(resolve("crates/opendox-import/tests/files/word.docx"));
const opened = await text();
check("the text is the file's", opened.startsWith("Word made this\nFirst heading\nPlain, bold, italic and red"), opened.slice(0, 80));
check("a short message, no list", (await toast()) === "Opened word.docx" && (await ev("document.getElementById('opened').hidden")), await toast());
const look = await ev(`(() => { const e = window.opendox.editor, t = e.text();
  const at = (s) => t.indexOf(s) + 1;
  const bold = JSON.parse(JSON.stringify(e.link_at(at("link with") > 0 ? at("link with") : t.indexOf("link and")+1) ?? null));
  return { link: bold, pages: document.querySelectorAll("#pages canvas").length,
    outline: [...document.querySelectorAll("#outline-list li")].map((l) => l.textContent.trim()) }; })()`);
check("the link", look.link === "https://example.com/", JSON.stringify(look));
check("headings in the outline", look.outline.includes("First heading") && look.outline.includes("Second heading"), JSON.stringify(look.outline));
check("the page break makes a second page", look.pages === 2, String(look.pages));
check("the comment", (await ev("document.body.textContent.includes('A comment')")) === true);
check("a comment without a date shows none", !(await ev("document.getElementById('comments').textContent.includes('1970')")));
check("the font menu names the file's font", (await ev("document.getElementById('font').selectedOptions[0]?.textContent")) === "Aptos Display");
if (OUT) {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(OUT, Buffer.from(shot.result.data, "base64"));
}

// 2. One undo brings the old document back; redo opens the file again.
await ev("window.opendox.view.undo()");
check("undo brings the old document back", (await text()) === before);
await ev("window.opendox.view.redo()");
check("redo opens it again", (await text()) === opened);

// 3. A file that had to change says what changed.
await open(merged);
const dialog = await ev(`(() => { const d = document.getElementById("opened");
  return { open: !d.hidden, items: [...d.querySelectorAll("li")].map((l) => l.textContent), focus: d.contains(document.activeElement) }; })()`);
check("a list of changes", dialog.open && dialog.items.length === 2, JSON.stringify(dialog));
check("in words", dialog.items.join(" ") === "Tracked changes were accepted. Merged table cells were split up.", JSON.stringify(dialog.items));
check("focus is in the dialog", dialog.focus);
if (OUT) {
  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync(OUT.replace(/\.png$/, "-changes.png"), Buffer.from(shot.result.data, "base64"));
}
await ev("document.getElementById('opened-undo').click()");
check("the dialog's way back", (await text()) === opened && (await ev("document.getElementById('opened').hidden")));

// 4. Files that can't be opened leave the document alone and say why.
await open(notWord);
check("not a Word file", (await toast()) === "This isn't a Word document (.docx)." && (await text()) === opened, await toast());
await open(old);
check("an old or locked file", (await toast()).startsWith("This is an old .doc file or has a password."), await toast());

// 5. Every change and error has its words in both languages.
const missing = await ev(`(async () => {
  const { EDITOR_STRINGS: en, EDITOR_STRINGS_MK: mk } = await import("/packages/editor/dist/strings.js");
  const keys = ["tracked-changes","hidden-text","equations","shapes","text-boxes","pictures","picture-placement","merged-cells","nested-tables","shading","line-heights","tab-stops","text-effects","numbering","sections","header-variants","endnotes","symbols"].map((k) => "opened." + k)
    .concat(["not-docx","old-or-encrypted","damaged","too-large"].map((k) => "open." + k));
  return keys.filter((k) => !mk[k] || !en[k]); })()`);
check("words for everything", missing.length === 0, JSON.stringify(missing));

// 6. Our own export opens the same.
const round = await ev(`(() => { const { view, editor } = window.opendox;
  const was = editor.text(); const warnings = view.importDocx(editor.export_docx(""));
  return { same: editor.text() === was, warnings }; })()`);
check("our own export comes back", round.same && round.warnings.length === 0, JSON.stringify(round));

// 7. Not in a document that can only be read.
const refused = await ev(`(() => { const { view, editor } = window.opendox; editor.set_read_only(true);
  try { view.importDocx(new Uint8Array(4)); return ""; } catch (e) { return e.message; } finally { editor.set_read_only(false); } })()`);
check("refused when read-only", refused.includes("read-only"), refused);

console.log(failures ? `\n${failures} failed` : "\nAll passed");
rmSync(dir, { recursive: true, force: true });
ws.close();
chrome.kill();
process.exit(failures ? 1 : 0);
