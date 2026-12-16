/**
 * Where fonts people add with the toolbar's Add font are kept, so documents that name them can
 * be drawn with them next time.
 *
 * A document stores a font's name, not the font, so a font kept in one browser is only there
 * for that browser. An app whose documents are shared keeps fonts on its server instead (a
 * {@link FontLibrary} of its own that uploads in `add` and lists in `all`), so everyone who
 * opens a document gets the same files.
 */

import type { AddedFont } from "./toolbar.js";

export interface FontLibrary {
  /** Every font kept, as file bytes. */
  all(): Promise<Uint8Array[]>;
  /** Keeps a font someone added. Throw to refuse it; the message is shown. */
  add(font: AddedFont): Promise<void>;
  /** Fonts added elsewhere (another tab) while this editor is open; returns a stop function. */
  onAdded?(fn: (data: Uint8Array) => void): () => void;
}

const STORE = "fonts";

/**
 * A font library in this browser (IndexedDB), shared with the page's other tabs
 * (BroadcastChannel), which add new fonts at once. Without IndexedDB it holds nothing and
 * refuses new fonts. For demos and single-person apps: nobody else sees these fonts.
 */
export async function openBrowserFontLibrary(name = "opendox-fonts"): Promise<FontLibrary> {
  const db = await openDb(name).catch((e: unknown) => {
    console.warn("opendox: the browser font library is unavailable:", e);
    return null;
  });
  const channel = "BroadcastChannel" in window ? new BroadcastChannel(name) : null;
  return {
    async all() {
      if (!db) return [];
      const rows = await request<{ data: ArrayBuffer }[]>(db.transaction(STORE).objectStore(STORE).getAll()).catch(() => []);
      return rows.map((r) => new Uint8Array(r.data));
    },
    async add({ file, data, families }) {
      if (!db) throw new Error("this browser can't keep fonts");
      // Keyed by content, so adding a file twice keeps one copy.
      const key = hex(await crypto.subtle.digest("SHA-256", data as BufferSource));
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).put({ key, name: file.name, families, data: data.slice().buffer });
      await done(tx);
      channel?.postMessage(data);
    },
    onAdded(fn) {
      const listener = (e: MessageEvent) => fn(new Uint8Array(e.data as ArrayBufferLike));
      channel?.addEventListener("message", listener);
      return () => channel?.removeEventListener("message", listener);
    },
  };
}

function openDb(name: string): Promise<IDBDatabase> {
  const open = indexedDB.open(name, 1);
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: "key" });
  return request(open);
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error ?? new Error("not saved"));
  });
}

function hex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
