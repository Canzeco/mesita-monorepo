// Admin › Translation reads and saves the apps' texts (MESITA-7421).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { configConflict, isIsoTimestamp } from "../admin/write-config.ts";
import { json, jsonError } from "../core/http.ts";
import { textProblem } from "./rules.ts";
import { englishKey, loadSavedTexts, repoText, type SavedText, TEXT_LANGUAGES, type TextApp, textKeys, type TextLanguage } from "./texts.ts";

/** Each page's apps. The place screen is drawn by every app, and is edited
 *  once; the checkout's legal lines are too, on App (`consumers`). Mesita Wallet
 *  draws App's texts, so its page holds only the ones it says its own way. */
const AUDIENCES: Record<string, readonly TextApp[]> = {
  consumers: ["phone", "place", "checkout"],
  guest: ["web"],
  wallet: ["wallet"],
  business: ["business"],
  service: ["service"],
  go: ["go"],
};

export const AUDIENCE_ERROR = `audience must be one of ${Object.keys(AUDIENCES).join(", ")}`;

export function audienceApps(raw: unknown): readonly TextApp[] | null {
  return typeof raw === "string" && Object.hasOwn(AUDIENCES, raw) ? AUDIENCES[raw] : null;
}

/** The text on screen in one language, why it needs a look, and its stamp. */
type Cell = { value: string | null; original: string | null; savedAt: string | null };
/** `ownEnglish` false: a plural form only Spanish has, beside English's `_other`,
 *  which is edited on its own row. */
type Row = { app: TextApp; key: string; en: Cell; es: Cell; ownEnglish: boolean; englishChanged: boolean };

const cellId = (app: string, key: string, language: string) => `${app}\n${key}\n${language}`;
const index = (saved: readonly SavedText[]) => new Map(saved.map((s) => [cellId(s.app, s.key, s.language), s]));

function rows(apps: readonly TextApp[], saved: readonly SavedText[]): Row[] {
  const at = index(saved);
  const cell = (app: TextApp, key: string, language: TextLanguage): Cell => {
    const original = repoText(app, language, key) ?? null;
    const row = at.get(cellId(app, key, language));
    return { value: row?.value ?? original, original, savedAt: row?.updated_at ?? null };
  };
  return apps.flatMap((app) =>
    textKeys(app).map((key) => {
      const enKey = englishKey(app, key);
      const en = cell(app, enKey, "en");
      const es = cell(app, key, "es-MX");
      const from = at.get(cellId(app, key, "es-MX"))?.source_text ?? en.original;
      return { app, key, en, es, ownEnglish: enKey === key, englishChanged: es.value !== null && from !== en.value };
    })
  );
}

export async function listTextsForAdmin(admin: SupabaseClient, body: Record<string, unknown>): Promise<Response> {
  const apps = audienceApps(body.audience);
  if (!apps) return jsonError(AUDIENCE_ERROR, 400);
  return json({ ok: true, rows: rows(apps, await loadSavedTexts(admin, apps)) });
}

type Change = { app: TextApp; key: string; language: TextLanguage; value: string | null; expected: string | null };

/** One change as the page sent it, or what is wrong with it. */
function readChange(raw: unknown, apps: readonly TextApp[]): Change | string {
  const c = (raw ?? {}) as Record<string, unknown>;
  const app = apps.find((a) => a === c.app);
  const language = TEXT_LANGUAGES.find((l) => l === c.language);
  if (!app || !language || typeof c.key !== "string") return "a change needs its app, key and language";
  const own = repoText(app, language, c.key) ?? (language === "es-MX" ? repoText(app, "en", englishKey(app, c.key)) : undefined);
  if (own === undefined) return `${c.key}: no such text`;
  if (c.value !== null && typeof c.value !== "string") return `${c.key}: value must be text, or null to reset`;
  const expected = c.savedAt ?? null;
  if (expected !== null && (typeof expected !== "string" || !isIsoTimestamp(expected))) return `${c.key}: savedAt must be the one the page read`;
  return { app, key: c.key, language, value: c.value, expected };
}

const CHANGES_MAX = 2000;

/** Saves a batch, all or nothing. A text equal to the repo's is stored as no
 *  row, unless it confirms a translation after its English changed. */
export async function saveTextsForAdmin(admin: SupabaseClient, by: string, body: Record<string, unknown>): Promise<Response> {
  const apps = audienceApps(body.audience);
  if (!apps) return jsonError(AUDIENCE_ERROR, 400);
  if (!Array.isArray(body.changes) || !body.changes.length || body.changes.length > CHANGES_MAX) {
    return jsonError(`changes must be 1 to ${CHANGES_MAX} texts`, 400);
  }
  const changes: Change[] = [];
  for (const raw of body.changes) {
    const change = readChange(raw, apps);
    if (typeof change === "string") return jsonError(change, 400);
    changes.push(change);
  }
  if (new Set(changes.map((c) => cellId(c.app, c.key, c.language))).size !== changes.length) return jsonError("a text is in the save twice", 400);

  const at = index(await loadSavedTexts(admin, apps));
  const touched = new Map(changes.map((c) => [cellId(c.app, c.key, c.language), c]));
  /** The English on screen once this save lands. */
  const englishAfter = (app: TextApp, key: string): string => {
    const k = englishKey(app, key);
    const id = cellId(app, k, "en");
    const own = repoText(app, "en", k)!;
    const change = touched.get(id);
    return change ? change.value ?? own : at.get(id)?.value ?? own;
  };

  const out = [];
  for (const c of changes) {
    const own = repoText(c.app, c.language, c.key);
    const translated = c.language !== "en";
    const english = translated ? englishAfter(c.app, c.key) : undefined;
    let value = c.value;
    if (value !== null) {
      const problem = textProblem({ app: c.app, key: c.key, value, base: own ?? repoText(c.app, "en", englishKey(c.app, c.key))!, english });
      if (problem) return json({ ok: false, code: "bad_text", error: `${c.key} ${problem}`, app: c.app, key: c.key, language: c.language }, 400);
      if (value === own && (!translated || english === repoText(c.app, "en", englishKey(c.app, c.key)))) value = null;
    }
    out.push({ app: c.app, key: c.key, language: c.language, value, source_text: english ?? null, expected: c.expected });
  }
  const { data, error } = await admin.rpc("app_texts_save", { p_changes: out, p_by: by });
  if (error) throw new Error(`app_texts_save: ${error.message}`);
  if (data === "conflict") return configConflict("Somebody else changed one of these texts. Reload, then save.");
  return json({ ok: true, rows: rows(apps, await loadSavedTexts(admin, apps)) });
}

