#!/usr/bin/env -S deno run --allow-read
// token-parity.ts — where the phone's place screen and the web's drift apart
// (MESITA-6385). Three parity passes (MESITA-6346, 6357, 6373) found drift only
// by reading both sides by hand; this reads them for you.
//
//   deno task token-parity             print every difference; exit 0
//   deno task token-parity --strict    exit 1 on a difference ALLOWED does
//                                      not excuse, or an ALLOWED entry that
//                                      excuses nothing
//
// TOKENS: every Tailwind value packages/place-profile/src writes (colours,
// corner radii, shadows, type sizes) against the phone's tokens
// (apps/mobile/shared/src/theme.ts, which reads the design system's
// generated/design-system.ts, MESITA-7505). A web value with no equal phone token is a difference.
// The reverse is not listed: the phone's theme serves every guest screen, not
// only the place screen. Radii and named shadows resolve through the host's
// theme (apps/web-business/src/app/globals.css, the place screen's console
// host) and otherwise through Tailwind v4's defaults.
//
// WORDS: the place catalog (packages/place-profile/src/i18n/catalog.ts, the
// phone's copy in apps/mobile/shared/src/generated/shared/i18n) against the
// phone. Each catalog key either side names as a string literal outside the
// catalog and its tests; a key one side reads and the other never does is a
// difference. A phone `place.*` key whose English is word for word a catalog
// sentence is the phone re-typing a web word. The phone's locale files and
// the catalog carry the same languages, and every phone `place.*` key is in
// every phone locale.
//
// The files are read as text, never imported: theme.ts imports react-native.

import { join } from "@std/path";
import { stripComments } from "./vocabulary-ratchet.ts";

type Difference = { id: string; line: string };

/** Why a Buy Credits key stays web-only (MESITA-6387). */
const BUY_CREDITS = "the web's Buy Credits confirm, receipt and error steps; the phone buys credits on its own screens with its own words";

/** Why a place screen value differs while the phone already wears the design
 *  system: packages/place-profile moves onto it in MESITA-7506, which deletes
 *  these entries (a stale one fails --strict). */
const PLACE_PROFILE_NEXT = "the phone wears the design system (MESITA-7505); the place screen package moves onto it in MESITA-7506";

/** A known, intended difference, by its id (as printed), and why it stays (MESITA-6387). */
const ALLOWED: Record<string, string> = {
  "color:#00000099": PLACE_PROFILE_NEXT,
  "color:#0084d1": PLACE_PROFILE_NEXT,
  "color:#009966": PLACE_PROFILE_NEXT,
  "color:#00a63e": PLACE_PROFILE_NEXT,
  "color:#00a85a": PLACE_PROFILE_NEXT,
  "color:#00d66f26": PLACE_PROFILE_NEXT,
  "color:#00d66f80": PLACE_PROFILE_NEXT,
  "color:#0a0a0a80": PLACE_PROFILE_NEXT,
  "color:#155dfc": PLACE_PROFILE_NEXT,
  "color:#1877f2": PLACE_PROFILE_NEXT,
  "color:#3a3a3a": PLACE_PROFILE_NEXT,
  "color:#9810fa": PLACE_PROFILE_NEXT,
  "color:#e7000b": PLACE_PROFILE_NEXT,
  "color:#f0fdf4": PLACE_PROFILE_NEXT,
  "color:#f6339a": PLACE_PROFILE_NEXT,
  "color:#fb2c36": PLACE_PROFILE_NEXT,
  "color:#fbbc04": PLACE_PROFILE_NEXT,
  "color:#ff8904": PLACE_PROFILE_NEXT,
  "color:#ffb900": PLACE_PROFILE_NEXT,
  "radius:rounded": PLACE_PROFILE_NEXT,
  "radius:rounded-lg": PLACE_PROFILE_NEXT,
  "radius:rounded-xl": PLACE_PROFILE_NEXT,
  "shadow:shadow-sm": PLACE_PROFILE_NEXT,
  "shadow:shadow-xl": PLACE_PROFILE_NEXT,
  "text:text-2xl": PLACE_PROFILE_NEXT,
  "text:text-3xl": PLACE_PROFILE_NEXT,
  "text:text-base": PLACE_PROFILE_NEXT,
  "text:text-lg": PLACE_PROFILE_NEXT,
  "text:text-sm": PLACE_PROFILE_NEXT,
  "text:text-xl": PLACE_PROFILE_NEXT,
  "color:#00c265": "the web's hover on the green Pay button (hover:bg-[#00c265]); a phone has no hover",
  "word:web-only:addCard": BUY_CREDITS,
  "word:web-only:priceChanged": BUY_CREDITS,
  "word:web-only:bankDeclined": BUY_CREDITS,
  "word:web-only:cardsLoadFailed": BUY_CREDITS,
  "word:web-only:confirmTitle": BUY_CREDITS,
  "word:web-only:confirmPayNow": BUY_CREDITS,
  "word:web-only:confirmCreditNow": BUY_CREDITS,
  "word:web-only:placeFullTitle": BUY_CREDITS,
  "word:web-only:placeFullLine": BUY_CREDITS,
  "word:web-only:receiptConfirmingTitle": BUY_CREDITS,
  "word:web-only:receiptConfirmingLine": BUY_CREDITS,
  "word:web-only:receiptYouPaid": BUY_CREDITS,
  "word:web-only:receiptCard": BUY_CREDITS,
  "word:web-only:receiptDate": BUY_CREDITS,
  "word:web-only:receiptReadyNow": BUY_CREDITS,
  "word:web-only:receiptYouGet": BUY_CREDITS,
  "word:web-only:receiptBonusAt": BUY_CREDITS,
  "word:web-only:receiptBonusLater": BUY_CREDITS,
  "word:web-only:receiptReady": BUY_CREDITS,
  "word:web-only:confirmBonusLands": BUY_CREDITS,
  "word:web-only:confirmBonusNow": BUY_CREDITS,
  "word:web-only:confirmBonusAt": BUY_CREDITS,
};

const root = join(import.meta.dirname!, "..");
const PHONE = "apps/mobile/shared/src";
const WEB = "packages/place-profile/src";
const HOST_CSS = "apps/web-business/src/app/globals.css";
const read = (path: string) => Deno.readTextFileSync(join(root, path));

// ── Colours ─────────────────────────────────────────────────────────────────

/** Tailwind v4's palette as hex, the steps the place screen uses. A step the
 *  web starts using and this table lacks is printed as unresolved. */
const PALETTE: Record<string, string> = {
  "amber-400": "#ffb900",
  "blue-600": "#155dfc",
  "emerald-600": "#009966",
  "green-50": "#f0fdf4",
  "green-600": "#00a63e",
  "neutral-950": "#0a0a0a",
  "orange-400": "#ff8904",
  "pink-500": "#f6339a",
  "purple-600": "#9810fa",
  "red-500": "#fb2c36",
  "red-600": "#e7000b",
  "sky-600": "#0084d1",
  "black": "#000000",
  "white": "#ffffff",
};

/** A colour as lowercase #rrggbb, with `aa` appended when not opaque; null when it is not a colour. */
function normalizeColor(value: string, alpha = 1): string | null {
  const v = value.trim().toLowerCase();
  let rgb: number[] | null = null;
  let a = alpha;
  const hex = v.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    if (h.length === 8) a *= parseInt(h.slice(6, 8), 16) / 255;
  }
  const fn = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/);
  if (fn) {
    rgb = [fn[1], fn[2], fn[3]].map(Number);
    if (fn[4]) a *= fn[4].endsWith("%") ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
  }
  if (!rgb) return null;
  const hh = (n: number) => Math.round(n).toString(16).padStart(2, "0");
  return `#${rgb.map(hh).join("")}${a >= 0.999 ? "" : hh(a * 255)}`;
}

/** One block of the generated DS (`  color: {` … `  },`) as name → raw text after the colon. */
function dsBlock(ds: string, name: string): Map<string, string> {
  const body = ds.match(new RegExp(`\\n  ${name}: \\{\\n([\\s\\S]*?)\\n  \\},`))?.[1];
  if (!body) throw new Error(`${PHONE}/generated/design-system.ts: no \`${name}\` block`);
  return new Map([...body.matchAll(/^\s*"?([\w-]+)"?:\s*(.+?),?$/gm)].map((m) => [m[1], m[2]]));
}

/** The phone's colour tokens: every colour of the design system, name → normalized value. */
function phoneColors(ds: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const [name, raw] of dsBlock(ds, "color")) {
    const value = normalizeColor(JSON.parse(raw));
    if (value) out.set(name, value);
  }
  return out;
}

const COLOR_PREFIX = "bg|text|border(?:-[trblxy])?|from|via|to|ring|fill|stroke|outline|decoration|divide|placeholder|accent|caret";

/** The colours the web's classes name: normalized value → the classes that name it. Unresolved palette steps key as `?<step>`. */
function webColors(sources: string[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  const add = (key: string, cls: string) => (out.get(key) ?? out.set(key, new Set()).get(key)!).add(cls);
  const re = new RegExp(`(?<![\\w-])(?:${COLOR_PREFIX})-(\\[#[0-9a-fA-F]{3,8}\\]|[a-z]+-\\d{2,3}|black|white)(?:\\/(\\d{1,3}))?(?![\\w-])`, "g");
  for (const text of sources) {
    for (const m of text.matchAll(re)) {
      const alpha = m[2] ? Number(m[2]) / 100 : 1;
      const raw = m[1].startsWith("[") ? m[1].slice(1, -1) : PALETTE[m[1]];
      if (!raw && !/^(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-/.test(m[1])) continue;
      add(raw ? normalizeColor(raw, alpha)! : `?${m[1]}`, m[0]);
    }
  }
  return out;
}

// ── Radii, shadows, type ────────────────────────────────────────────────────

/** The host's corner radii in px, from `--radius` and its `--radius-<step>: calc(…)` lines. */
function hostRadii(css: string): Record<string, number> {
  const base = css.match(/--radius:\s*([\d.]+)rem/);
  if (!base) throw new Error(`${HOST_CSS}: no --radius in rem`);
  const r = parseFloat(base[1]) * 16;
  const out: Record<string, number> = {};
  for (const m of css.matchAll(/--radius-(\w+):\s*(?:var\(--radius\)|calc\(var\(--radius\)\s*([+-])\s*(\d+)px\));/g)) {
    out[m[1]] ??= m[2] ? r + (m[2] === "+" ? 1 : -1) * Number(m[3]) : r;
  }
  return out;
}

/** The phone's radius scale: theme.ts's step names, each a DS.radius token. */
function phoneRadii(theme: string, ds: string): Record<string, number> {
  const system = dsBlock(ds, "radius");
  const body = theme.match(/export const radius = \{([\s\S]*?)\} as const;/)?.[1] ?? "";
  const out: Record<string, number> = {};
  for (const m of body.matchAll(/"?(\w+)"?:\s*DS\.radius\.(\w+)/g)) out[m[1]] = Number(system.get(m[2]));
  return out;
}

/** Tailwind v4's shadows, used when the host's theme does not set `--shadow-<step>`. */
const SHADOWS: Record<string, string> = {
  "2xs": "0 1px rgb(0 0 0 / 0.05)",
  "xs": "0 1px 2px 0 rgb(0 0 0 / 0.05)",
  "sm": "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
  "md": "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
  "lg": "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
  "xl": "0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
  "2xl": "0 25px 50px -12px rgb(0 0 0 / 0.25)",
};

/** One shadow as comparable text: colours normalized, `0px` as `0`, a missing spread as 0. */
function normalizeShadow(value: string): string {
  return value.split(/,(?![^(]*\))/).map((layer) => {
    const color = layer.match(/(?:rgba?|oklch)\([^)]*\)|#[0-9a-f]{3,8}/i)?.[0] ?? "";
    const nums = layer.replace(color, "").trim().split(/\s+/).filter(Boolean).map((n) => n.replace(/^0px$/, "0").replace(/px$/, ""));
    const inset = nums[0] === "inset" ? (nums.shift(), "inset ") : "";
    while (nums.length < 4) nums.push("0");
    return `${inset}${nums.join(" ")} ${normalizeColor(color) ?? color.toLowerCase()}`;
  }).join(", ");
}

/** Tailwind v4's text steps: size and line height in px. */
const TEXT: Record<string, [number, number]> = {
  "xs": [12, 16], "sm": [14, 20], "base": [16, 24], "lg": [18, 28], "xl": [20, 28],
  "2xl": [24, 32], "3xl": [30, 36], "4xl": [36, 40], "5xl": [48, 48],
};

/** The phone's type: theme.ts's `text` steps (size, line height), each a DS.type style, and every size the system has. */
function phoneType(theme: string, ds: string): { scale: Record<string, [number, number]>; sizes: Set<number> } {
  const system = new Map([...dsBlock(ds, "type")].map(([k, v]) => {
    const n = (f: string) => Number(v.match(new RegExp(`${f}: ([\\d.]+)`))?.[1]);
    return [k, [n("fontSize"), n("lineHeight")] as [number, number]];
  }));
  const body = theme.match(/export const text = \{([\s\S]*?)\n\} as const;/)?.[1] ?? "";
  const scale: Record<string, [number, number]> = {};
  for (const m of body.matchAll(/^\s*"?(\w+)"?:\s*(?:\{\s*\.\.\.)?ds\("(\w+)"\)/gm)) scale[m[1]] = system.get(m[2])!;
  return { scale, sizes: new Set([...system.values()].map(([size]) => size)) };
}

// ── The comparison ──────────────────────────────────────────────────────────

type Inputs = {
  theme: string;
  /** The design system's generated tokens (apps/mobile/shared/src/generated/design-system.ts). */
  ds: string;
  hostCss: string;
  /** place-profile's sources, catalog and tests left out. */
  web: string[];
  /** The phone's sources, its catalog copy and tests left out. */
  phone: string[];
  catalog: string;
  /** Phone locale file name (no .json) → parsed JSON. */
  locales: Record<string, unknown>;
};

function tokenDifferences(i: Inputs): Difference[] {
  const out: Difference[] = [];
  const colors = phoneColors(i.ds);
  const values = new Map<string, string[]>();
  for (const [name, v] of colors) (values.get(v) ?? values.set(v, []).get(v)!).push(name);
  for (const [value, classes] of [...webColors(i.web)].sort(([a], [b]) => a.localeCompare(b))) {
    const named = [...classes].sort().join(" ");
    if (value.startsWith("?")) out.push({ id: `color:${value}`, line: `colour: ${named} is a Tailwind step PALETTE in scripts/token-parity.ts does not resolve` });
    else if (!values.has(value)) out.push({ id: `color:${value}`, line: `colour: the web's ${named} (${value}) is no phone colour token` });
  }

  const host = hostRadii(i.hostCss);
  const phone = phoneRadii(i.theme, i.ds);
  const used = new Set([...i.web.join("\n").matchAll(/(?<![\w-])rounded(?:-(?:[trblse]{1,2}|[se]{2}))?(?:-(\w+))?(?![\w-])/g)].map((m) => m[1] ?? ""));
  for (const step of [...used].sort()) {
    if (step === "none" || step === "full") continue;
    // `rounded` alone is Tailwind v4's fixed 0.25rem, not a themed step.
    const px = step === "" ? 4 : host[step] ?? { xs: 2, sm: 4, md: 6, lg: 8, xl: 12, "2xl": 16, "3xl": 24, "4xl": 32 }[step];
    const cls = step ? `rounded-${step}` : "rounded";
    const key = step || "base";
    if (px === undefined) out.push({ id: `radius:${cls}`, line: `radius: ${cls} is no step the host or Tailwind defines` });
    else if (phone[key] !== px) out.push({ id: `radius:${cls}`, line: `radius: the web's ${cls} is ${px}px; the phone's radius.${key} is ${phone[key] ?? "missing"}` });
  }

  const phoneShadows = [...dsBlock(i.ds, "shadow").values()].map((raw) => normalizeShadow(JSON.parse(raw)));
  const hostShadow = (step: string) => i.hostCss.match(new RegExp(`--shadow-${step}:\\s*([^;]+);`))?.[1];
  for (const step of [...new Set([...i.web.join("\n").matchAll(/(?<![\w-])shadow(?:-([\w-]+))?(?![\w-])/g)].map((m) => m[1] ?? ""))].sort()) {
    const cls = step ? `shadow-${step}` : "shadow";
    if (step === "none" || /^(?:\[|black|white|[a-z]+-\d)/.test(step)) continue;
    const css = hostShadow(step || "sm") ?? SHADOWS[step || "sm"];
    if (!css) out.push({ id: `shadow:${cls}`, line: `shadow: ${cls} is no shadow the host or Tailwind defines` });
    else if (!phoneShadows.includes(normalizeShadow(css))) out.push({ id: `shadow:${cls}`, line: `shadow: the web's ${cls} (${css}) is no phone shadow token` });
  }

  const type = phoneType(i.theme, i.ds);
  for (const m of [...new Set([...i.web.join("\n").matchAll(/(?<![\w-])text-(xs|sm|base|lg|xl|[2-9]xl|\[[\d.]+(?:rem|px)\])(?![\w-])/g)].map((m) => m[1]))].sort()) {
    if (m.startsWith("[")) {
      const px = m.endsWith("rem]") ? parseFloat(m.slice(1)) * 16 : parseFloat(m.slice(1));
      if (!type.sizes.has(px)) out.push({ id: `text:text-${m}`, line: `type: the web's text-${m} (${px}px) is no phone font size` });
      continue;
    }
    const [size, line] = TEXT[m];
    const p = type.scale[m];
    if (!p || p[0] !== size || p[1] !== line) out.push({ id: `text:text-${m}`, line: `type: the web's text-${m} is ${size}/${line}px; the phone's text.${m} is ${p ? p.join("/") + "px" : "missing"}` });
  }
  return out;
}

/** The catalog's keys and its locales, read from the catalog's text. */
function catalogShape(catalog: string): { keys: string[]; locales: string[]; english: Map<string, string> } {
  const code = stripComments(catalog);
  const union = code.match(/export type PlaceProfileCatalogKey =([\s\S]*?);/)?.[1];
  if (!union) throw new Error(`${WEB}/i18n/catalog.ts: no PlaceProfileCatalogKey union`);
  const keys = [...union.matchAll(/\|\s*"(\w+)"/g)].map((m) => m[1]);
  const locales = [...(code.match(/export type PlaceProfileLocale =([^;]*);/)?.[1] ?? "").matchAll(/"([\w-]+)"/g)].map((m) => m[1]);
  const en = code.match(/\n {2}en: \{([\s\S]*?)\n {2}\},/)?.[1] ?? "";
  const english = new Map([...en.matchAll(/^\s*(\w+):\s*("(?:[^"\\]|\\.)*")/gm)].map((m) => [m[1], JSON.parse(m[2]) as string]));
  return { keys, locales, english };
}

/** A JSON object's leaves as dotted keys. */
function leaves(value: unknown, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) for (const [kk, vv] of leaves(v, `${prefix}${k}.`)) out.set(kk, vv);
  } else out.set(prefix.slice(0, -1), String(value));
  return out;
}

function wordDifferences(i: Inputs): Difference[] {
  const out: Difference[] = [];
  const { keys, locales, english } = catalogShape(i.catalog);
  const names = (texts: string[]) => {
    const all = texts.join("\n");
    return new Set(keys.filter((k) => new RegExp(`["'\`]${k}["'\`]`).test(all)));
  };
  const web = names(i.web);
  const phone = names(i.phone);
  for (const k of keys) {
    // A short word (`word…`: a button, a title) may be on one side only: the
    // two draw different controls. Its sentence twin below still counts.
    if (/^word[A-Z]/.test(k)) continue;
    if (web.has(k) && !phone.has(k)) out.push({ id: `word:web-only:${k}`, line: `words: the web reads the catalog's "${k}"; the phone never does` });
    if (phone.has(k) && !web.has(k)) out.push({ id: `word:phone-only:${k}`, line: `words: the phone reads the catalog's "${k}"; the web never does` });
  }

  const phoneLocales = Object.keys(i.locales).sort();
  for (const l of locales) if (!phoneLocales.includes(l)) out.push({ id: `locale:phone-lacks:${l}`, line: `words: the catalog speaks ${l}; the phone has no locales/${l}.json` });
  for (const l of phoneLocales) if (!locales.includes(l)) out.push({ id: `locale:catalog-lacks:${l}`, line: `words: the phone speaks ${l}; the catalog has no ${l}` });

  const place = Object.fromEntries(phoneLocales.map((l) => [l, leaves((i.locales[l] as Record<string, unknown>)?.place ?? {}, "place.")]));
  const every = new Set(phoneLocales.flatMap((l) => [...place[l].keys()]));
  for (const key of [...every].sort()) {
    const missing = phoneLocales.filter((l) => !place[l].has(key));
    if (missing.length) out.push({ id: `word:missing:${key}`, line: `words: the phone's ${key} is missing in ${missing.join(", ")}` });
  }
  const byText = new Map([...english].map(([k, v]) => [v, k]));
  for (const [key, text] of place.en ?? []) {
    const twin = byText.get(text.replace(/\{\{(\w+)\}\}/g, "{$1}"));
    if (twin) out.push({ id: `word:retyped:${key}`, line: `words: the phone's ${key} re-types the catalog's "${twin}" ("${text}")` });
  }
  return out;
}

/** Every difference, the ones ALLOWED excuses marked, and ALLOWED entries that excuse nothing. */
function compare(i: Inputs, allowed: Record<string, string> = ALLOWED) {
  const all = [...tokenDifferences(i), ...wordDifferences(i)];
  const ids = new Set(all.map((d) => d.id));
  return {
    open: all.filter((d) => !(d.id in allowed)),
    excused: all.filter((d) => d.id in allowed),
    stale: Object.keys(allowed).filter((id) => !ids.has(id)),
  };
}

// ── Reading the repo ────────────────────────────────────────────────────────

function sources(dir: string, skip: (path: string) => boolean): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const e of Deno.readDirSync(join(root, d))) {
      const path = `${d}/${e.name}`;
      if (e.isDirectory) { if (e.name !== "node_modules") walk(path); continue; }
      if (/\.(?:ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && !skip(path)) out.push(stripComments(read(path)));
    }
  };
  walk(dir);
  return out;
}

function readInputs(): Inputs {
  const locales: Record<string, unknown> = {};
  for (const e of Deno.readDirSync(join(root, PHONE, "lib/i18n/locales"))) {
    if (e.name.endsWith(".json")) locales[e.name.slice(0, -5)] = JSON.parse(read(`${PHONE}/lib/i18n/locales/${e.name}`));
  }
  return {
    theme: read(`${PHONE}/theme.ts`),
    ds: read(`${PHONE}/generated/design-system.ts`),
    hostCss: read(HOST_CSS),
    web: sources(WEB, (p) => p === `${WEB}/i18n/catalog.ts`),
    // Both phone apps' code: the shared folder and each app's own (MESITA-6935).
    phone: [PHONE, "apps/mobile/consumer/src", "apps/mobile/business/src"].flatMap((dir) =>
      sources(dir, (p) => p === `${PHONE}/generated/shared/i18n/catalog.ts`)
    ),
    catalog: read(`${WEB}/i18n/catalog.ts`),
    locales,
  };
}

if (import.meta.main) {
  const strict = Deno.args.includes("--strict");
  const { open, excused, stale } = compare(readInputs());
  for (const d of open) console.log(`DIFF ${d.id}\n     ${d.line}`);
  for (const d of excused) console.log(`ok   ${d.id} (allowed: ${ALLOWED[d.id]})`);
  for (const id of stale) console.log(`STALE ${id}: ALLOWED excuses a difference that is gone; delete its entry`);
  console.log(`token-parity: ${open.length} difference(s), ${excused.length} allowed, ${stale.length} stale allowance(s)${strict ? "" : " (report only; --strict fails on a difference or a stale allowance)"}`);
  Deno.exit(strict && (open.length || stale.length) ? 1 : 0);
}
