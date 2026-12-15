// The demo's font library. Fonts people add with the toolbar are kept in this browser
// (IndexedDB) and sent to the demo's other open tabs (BroadcastChannel), which add them at
// once. A real app keeps them on its server instead, so everyone who opens a document gets
// the same files: a document stores a font's name, not the font.

const DB_NAME = "opendox-demo-fonts";
const STORE = "fonts";

/**
 * Opens the library. `all()` gives every stored font's bytes, `add(font)` stores one (the
 * toolbar's `onAddFont`), and `onAdded(fn)` hears about fonts another tab added.
 */
export async function openFontLibrary() {
  const db = await openDb().catch((e) => {
    console.warn("font library unavailable:", e);
    return null;
  });
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(DB_NAME) : null;
  return {
    async all() {
      if (!db) return [];
      const rows = await request(db.transaction(STORE).objectStore(STORE).getAll()).catch(() => []);
      return rows.map((r) => new Uint8Array(r.data));
    },
    async add({ file, data, families }) {
      if (!db) throw new Error("this browser can't store fonts here");
      // Keyed by content, so adding a file twice keeps one copy.
      const key = hex(await crypto.subtle.digest("SHA-256", data));
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ key, name: file.name, families, data: data.slice().buffer });
      await done(tx);
      channel?.postMessage(data);
    },
    onAdded(fn) {
      channel?.addEventListener("message", (e) => fn(new Uint8Array(e.data)));
    },
  };
}

function openDb() {
  const open = indexedDB.open(DB_NAME, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "key" });
  return request(open);
}

function request(r) {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("not saved"));
  });
}

function hex(buffer) {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
