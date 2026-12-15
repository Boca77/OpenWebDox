// Copies the engine (the wasm-pack build of opendox-wasm) and the bundled fonts into the
// editor package, so `@opendox/editor/engine` works once installed. Run by the package's
// build; needs `npm run build:wasm` first.
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = join(root, "crates/opendox-wasm/pkg");
const out = join(root, "packages/editor");

if (!existsSync(join(pkg, "opendox_wasm_bg.wasm"))) {
  console.error("copy-engine: no engine build in crates/opendox-wasm/pkg: run `npm run build:wasm` first");
  process.exit(1);
}
for (const dir of ["wasm", "fonts"]) {
  rmSync(join(out, dir), { recursive: true, force: true });
  mkdirSync(join(out, dir));
}
for (const f of ["opendox_wasm.js", "opendox_wasm.d.ts", "opendox_wasm_bg.wasm", "opendox_wasm_bg.wasm.d.ts"]) {
  copyFileSync(join(pkg, f), join(out, "wasm", f));
}
// The fonts in the repository (Noto, SIL OFL 1.1). The optional CJK ones stay out: too big.
const fonts = join(root, "fonts/noto");
for (const f of readdirSync(fonts).filter((f) => f.endsWith(".ttf") || f === "OFL.txt")) {
  copyFileSync(join(fonts, f), join(out, "fonts", f));
}
