// OpenAI's moderation endpoint (MESITA-6908): one photo or one text in, the
// categories OpenAI flagged out. The endpoint is free of charge. Used only by
// the Edition checks (_shared/edition/check.ts); Create, Enrich and the
// Updation levels never call it.
//
// Never throws: a missing key, a timeout, a non-200 or an answer of another
// shape is `{ ok: false, reason }`, and the caller decides what that means.

import { encodeBase64 } from "jsr:@std/encoding@1/base64";

const MODERATION_URL = "https://api.openai.com/v1/moderations";
// The name lives with the other model names (MESITA-7327), so the admin
// list reads it without importing this caller.
import { MODERATION_MODEL } from "../../core/models-config.ts";
const TIMEOUT_MS = 12_000;

/** Every category omni-moderation answers, in OpenAI's own names. */
export const MODERATION_CATEGORIES = [
  "sexual",
  "sexual/minors",
  "violence",
  "violence/graphic",
  "self-harm",
  "self-harm/intent",
  "self-harm/instructions",
  "harassment",
  "harassment/threatening",
  "hate",
  "hate/threatening",
  "illicit",
  "illicit/violent",
] as const;
export type ModerationCategory = (typeof MODERATION_CATEGORIES)[number];

/** The categories OpenAI judges on a photo; the rest it judges on text only. */
export const IMAGE_CATEGORIES: readonly ModerationCategory[] = [
  "sexual",
  "violence",
  "violence/graphic",
  "self-harm",
  "self-harm/intent",
  "self-harm/instructions",
];

export type ModerationInput =
  | { kind: "photo"; bytes: Uint8Array; mime: string }
  | { kind: "text"; text: string };

export type ModerationResult =
  | { ok: true; flagged: ModerationCategory[] }
  | { ok: false; reason: string };

type ModerationDeps = { apiKey?: string; fetchImpl?: typeof fetch; timeoutMs?: number };

/** Ask OpenAI about one photo or one text. `flagged` lists every category it
 *  answered true for, known names only. */
export async function moderate(input: ModerationInput, deps: ModerationDeps = {}): Promise<ModerationResult> {
  const apiKey = (deps.apiKey ?? Deno.env.get("OPENAI_KEY") ?? "").trim();
  if (!apiKey) return { ok: false, reason: "no_key" };
  const part = input.kind === "photo"
    ? { type: "image_url", image_url: { url: `data:${input.mime};base64,${encodeBase64(input.bytes)}` } }
    : { type: "text", text: input.text };
  let res: Response;
  try {
    res = await (deps.fetchImpl ?? fetch)(MODERATION_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODERATION_MODEL, input: [part] }),
      signal: AbortSignal.timeout(deps.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (e) {
    return { ok: false, reason: e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network" };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => {});
    return { ok: false, reason: `http_${res.status}` };
  }
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return { ok: false, reason: "bad_json" };
  }
  const categories = (data as { results?: Array<{ categories?: unknown }> } | null)?.results?.[0]?.categories;
  if (!categories || typeof categories !== "object" || Array.isArray(categories)) {
    return { ok: false, reason: "bad_shape" };
  }
  const answered = categories as Record<string, unknown>;
  return { ok: true, flagged: MODERATION_CATEGORIES.filter((c) => answered[c] === true) };
}
