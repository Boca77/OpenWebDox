// The page's own strings, in Macedonian (the default) and English; the editor package has its
// own in both. The markup carries the Macedonian text plus a key; `applyI18n` swaps in the page
// language's text.

export const STRINGS = {
  mk: {
    "app.title": "Документ",
    "doc.untitled": "Без наслов",
    "error.start": "Уредувачот не можеше да се вчита: {error}",
    "theme.dark": "Темен режим",
  },
  en: {
    "app.title": "Document",
    "doc.untitled": "Untitled",
    "error.start": "The editor couldn't load: {error}",
    "theme.dark": "Dark mode",
  },
};

/** The page language, set by theme.js before first paint. */
export const lang = document.documentElement.lang === "en" ? "en" : "mk";

/** The string for `key` in the page language, with `{name}` placeholders filled from `vars`. */
export function t(key, vars = {}) {
  const s = STRINGS[lang][key] ?? STRINGS.mk[key];
  if (s === undefined) {
    console.warn(`i18n: no string for ${key}`);
    return key;
  }
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

/** Fills `[data-i18n]` text and `[data-i18n-<attr>]` attributes under `root`. */
export function applyI18n(root = document) {
  for (const el of root.querySelectorAll("[data-i18n]")) el.textContent = t(el.dataset.i18n);
  for (const attr of ["aria-label", "title"]) {
    for (const el of root.querySelectorAll(`[data-i18n-${attr}]`)) {
      el.setAttribute(attr, t(el.getAttribute(`data-i18n-${attr}`)));
    }
  }
}

// Month names in the genitive, as dates are written in words ("14 декември 2026").
const MONTHS = {
  mk: ["јануари", "февруари", "март", "април", "мај", "јуни", "јули", "август", "септември", "октомври", "ноември", "декември"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
};
const TODAY = { mk: "Денес", en: "Today" };

/** Year, month (1-12), day, hour and minute of `ms` in Europe/Skopje, eFakta's time zone. */
function skopje(ms) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Skopje",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type).value;
  return { y: +get("year"), m: +get("month"), d: +get("day"), time: `${get("hour")}:${get("minute")}` };
}

/** "Денес 14:30" for today, else "14 декември 2026, 14:30" (Europe/Skopje). */
export function formatDateTime(ms, now = Date.now()) {
  const a = skopje(ms);
  const b = skopje(now);
  if (a.y === b.y && a.m === b.m && a.d === b.d) return `${TODAY[lang]} ${a.time}`;
  return `${a.d} ${MONTHS[lang][a.m - 1]} ${a.y}, ${a.time}`;
}
