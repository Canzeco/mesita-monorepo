// The apps' texts (MESITA-7421): the repo's catalogs (catalogs.ts, generated)
// with what an admin changed in Admin › Translation (public.app_texts) on top.
// docs/languages/backend-texts.md.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { json, jsonError } from "../core/http.ts";
import { CHECKOUT_COPY_DEFAULTS } from "../wallet/checkout-copy.ts";
import { CATALOGS as APP_CATALOGS } from "./catalogs.ts";
import { slotsFit } from "./rules.ts";

/** Every text: the apps' catalogs, and the checkout's legal lines, which no
 *  app holds (MESITA-7449). */
export const CATALOGS: typeof APP_CATALOGS = {
  ...APP_CATALOGS,
  checkout: {
    en: Object.fromEntries(Object.entries(CHECKOUT_COPY_DEFAULTS).map(([line, t]) => [line, t.en])),
    "es-MX": Object.fromEntries(Object.entries(CHECKOUT_COPY_DEFAULTS).map(([line, t]) => [line, t.es])),
  },
};

const TEXT_APPS = ["phone", "wallet", "web", "place", "business", "service", "go", "checkout"] as const;
export type TextApp = (typeof TEXT_APPS)[number];
export const TEXT_LANGUAGES = ["en", "es-MX"] as const;
export type TextLanguage = (typeof TEXT_LANGUAGES)[number];

/** One saved text: a row of public.app_texts. */
export type SavedText = {
  app: TextApp;
  key: string;
  language: TextLanguage;
  value: string;
  source_text: string | null;
  updated_at: string;
};

/** The repo's text of one key in one language. */
export function repoText(app: TextApp, language: TextLanguage, key: string): string | undefined {
  const catalog = CATALOGS[app]?.[language];
  return catalog && Object.hasOwn(catalog, key) ? catalog[key] : undefined;
}

/** Every key of an app, in the catalog's order: English's, then the plural
 *  forms only Spanish has. */
export function textKeys(app: TextApp): string[] {
  return [...new Set(TEXT_LANGUAGES.flatMap((l) => Object.keys(CATALOGS[app][l])))];
}

/** The key whose English a text answers to: itself, or English's `_other` for
 *  a plural form English has not. */
export function englishKey(app: TextApp, key: string): string {
  return repoText(app, "en", key) === undefined ? key.replace(/_(zero|one|two|few|many)$/, "_other") : key;
}

const PAGE = 1000;

/** Every saved text of these apps. Throws when the read fails: an app then
 *  keeps the texts it has. */
export async function loadSavedTexts(admin: SupabaseClient, apps: readonly TextApp[]): Promise<SavedText[]> {
  const out: SavedText[] = [];
  for (let from = 0;; from += PAGE) {
    const { data, error } = await admin.from("app_texts")
      .select("app, key, language, value, source_text, updated_at")
      .in("app", [...apps])
      .order("app", { ascending: true }).order("key", { ascending: true }).order("language", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`app_texts read: ${error.message}`);
    out.push(...(data ?? []) as SavedText[]);
    if ((data ?? []).length < PAGE) return out;
  }
}

export type ResolvedTexts = Partial<Record<TextApp, Record<TextLanguage, Record<string, string>>>>;

/** What an app shows: the repo's texts with the saved ones over them. A saved
 *  text whose key is gone, or whose slots the code no longer fills, is left
 *  out, so it never shows as a raw `{{slot}}`. */
export function resolveTexts(apps: readonly TextApp[], saved: readonly SavedText[]): ResolvedTexts {
  const out: ResolvedTexts = {};
  for (const app of apps) {
    out[app] = { en: { ...CATALOGS[app].en }, "es-MX": { ...CATALOGS[app]["es-MX"] } };
  }
  for (const s of saved) {
    const texts = out[s.app]?.[s.language];
    if (!texts) continue;
    const base = repoText(s.app, s.language, s.key) ?? repoText(s.app, "en", englishKey(s.app, s.key));
    if (base !== undefined && slotsFit(s.value, base)) texts[s.key] = s.value;
  }
  return out;
}

async function versionOf(texts: ResolvedTexts): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(texts)));
  return Array.from(new Uint8Array(hash).slice(0, 8), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The answer of consumer-, business- and service-texts-get. `have` is the
 *  version the caller already holds. */
export async function textsAnswer(admin: SupabaseClient, apps: readonly TextApp[], have: unknown): Promise<Response> {
  let saved: SavedText[];
  try {
    saved = await loadSavedTexts(admin, apps);
  } catch (e) {
    console.error("[texts]", errorMessage(e));
    return jsonError("Couldn't read the texts", 500);
  }
  const texts = resolveTexts(apps, saved);
  const version = await versionOf(texts);
  return json(have === version ? { ok: true, version, unchanged: true } : { ok: true, version, texts });
}
