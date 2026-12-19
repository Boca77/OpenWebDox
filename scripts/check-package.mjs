// Checks the npm package as an app would get it: packs @opendox/editor, unpacks the tarball
// into an empty folder as node_modules/@opendox/editor, serves a page that imports it by
// path (no bundler), and drives it in headless Chrome: the editor appears, takes typing,
// draws it, and the screen-reader copy holds it. Also lists what the tarball holds.
//
// Needs `npm run build` first. Usage: node scripts/check-package.mjs
// `--from-npm[=VERSION]` checks the published package instead (default: latest), as
// downloaded from the registry.
// Set CHROME to the browser binary if it isn't at the default Windows path.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "opendox-package-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const published = process.argv.find((a) => a.startsWith("--from-npm"));
const spec = published ? `@opendox/editor@${published.split("=")[1] || "latest"}` : null;
// npm 12 gives an object keyed by package name, older ones a list: take the first either way.
const [packed] = Object.values(JSON.parse(
  execFileSync(npm, ["pack", ...(spec ? [spec] : []), "--json", "--pack-destination", dir], {
    cwd: "packages/editor",
    encoding: "utf8",
    shell: process.platform === "win32",
  }),
));
if (spec) console.log(`      from the registry: ${packed.id}`);
let failures = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  -> " + detail}`);
  if (!ok) failures++;
};
const files = packed.files.map((f) => f.path);
console.log(`      ${packed.filename}: ${(packed.size / 1e6).toFixed(1)} MB packed, ${(packed.unpackedSize / 1e6).toFixed(1)} MB unpacked, ${files.length} files`);
for (const want of ["dist/index.js", "dist/engine.js", "dist/index.d.ts", "wasm/opendox_wasm_bg.wasm", "fonts/NotoSans-Regular.ttf", "fonts/OFL.txt", "LICENSE", "README.md"]) {
  check(`ships ${want}`, files.includes(want));
}
check("ships no sources, maps or tests", !files.some((f) => f.startsWith("src/") || f.endsWith(".map") || f.includes("test")));

const app = join(dir, "app");
const home = join(app, "node_modules/@opendox/editor");
mkdirSync(home, { recursive: true });
// Relative paths: some tar builds read "C:" in a path as a host name.
execFileSync("tar", ["-xzf", packed.filename, "-C", "app/node_modules/@opendox/editor", "--strip-components=1"], { cwd: dir });
writeFileSync(
  join(app, "index.html"),
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>app</title></head><body>
<main id="doc"></main>
<script type="module">
  import { createEditor } from "./node_modules/@opendox/editor/dist/engine.js";
  import { Collaboration, EditorView } from "./node_modules/@opendox/editor/dist/index.js";
  const made = await createEditor(document.getElementById("doc"), { text: "Hello from the package." });
  await made.fontsLoaded;
  window.app = { ...made, Collaboration, EditorView };
  document.body.dataset.ready = "true";
</script></body></html>`,
);

const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".ttf": "font/ttf" };
const server = createServer((req, res) => {
  const path = normalize(join(app, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  try {
    if (!path.startsWith(app) || !statSync(path).isFile()) throw new Error();
    res.writeHead(200, { "content-type": types[extname(path)] ?? "application/octet-stream" });
    res.end(readFileSync(path));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const CHROME = process.env.CHROME ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=9352", "--window-size=900,900", `--user-data-dir=${join(dir, "profile")}`, "about:blank"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
// Up to 30 s: a cold start on a CI machine takes more than 10.
for (let i = 0; i < 150 && !targets?.some((t) => t.type === "page"); i++) {
  await sleep(200);
  targets = await fetch("http://127.0.0.1:9352/json").then((r) => r.json()).catch(() => null);
}
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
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
await send("Page.navigate", { url: `http://127.0.0.1:${port}/index.html` });
for (let i = 0; i < 150 && !(await ev("document.body?.dataset.ready === 'true'").catch(() => false)); i++) await sleep(100);
check("the editor starts from the installed package", await ev("document.body.dataset.ready === 'true'"), errors.join(" | "));
check("…with its toolbar", await ev("!!document.querySelector('[role=toolbar]')"));
await ev("window.app.view.focusEditor()");
// A new editor starts with the caret at the beginning, as Word does.
await send("Input.insertText", { text: "Typed. " });
check("typing goes in", (await ev("window.app.editor.text()")) === "Typed. Hello from the package.", await ev("window.app.editor.text()"));
check("it is drawn", (await ev("window.app.editor.page_glyphs(0).length / 7")) > 20);
check("every bundled font loaded", (await ev("window.app.editor.missing_chars()")) === "");
await ev("window.app.view.screenReader.update()");
check("the screen-reader copy holds it", (await ev("document.querySelector('.opendox-a11y[role=document]').textContent")) === "Typed. Hello from the package.", await ev("document.querySelector('.opendox-a11y[role=document]').textContent"));
await ev("window.app.destroy()");
check("destroy empties the container", (await ev("document.getElementById('doc').children.length + document.querySelectorAll('[role=toolbar]').length")) === 0);
check("no errors on the page", errors.length === 0, errors.join(" | "));

ws.close();
chrome.kill();
server.close();
await sleep(300);
rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
