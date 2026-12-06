// consumer-memo-ask's turn (MESITA-5448): the memo config, the Chat
// Agent over the pipelines, the OpenAI answer and the reply, once the index
// has let a member in and parsed the body.

import { json } from "../core/http.ts";
import { callerLimitRefusal, limitSubjectId } from "../core/limits.ts";
import type { EFEnv } from "../core/auth.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type DiscoveryConfig, loadDiscoveryConfig } from "./discovery-config.ts";
import { deepDepsFor, runDeepPipeline } from "./deep-pipeline.ts";
import { areaMesitaPlaces } from "./area-pipeline.ts";
import { nameGooglePlaces } from "./name-pipeline.ts";
import {
  type ChatPipelines,
  type ChatPlace,
  chatContextForModel,
  extractChatIntent,
  runChatAgent,
} from "./chat-agent.ts";
import { resolveMemoSystemPrompt } from "./memo-prompt.ts";
import { createMemoData } from "./memo-data.ts";
import { DEFAULT_MODELS_CONFIG } from "../core/models-config.ts";
import { completeChatTurn, sanitizeChatHistory } from "./memo-openai-turn.ts";
import { toPlainText } from "./memo-text.ts";

export type MemoBody = {
  query?: string;
  history?: unknown;
  /** The guest's location, when they shared it (Area's anchor). */
  latitude?: unknown;
  longitude?: unknown;
};

function anchorOf(lat: unknown, lng: unknown): { lat: number; lng: number } | null {
  const a = typeof lat === "number" ? lat : Number.NaN;
  const b = typeof lng === "number" ? lng : Number.NaN;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  if (Math.abs(a) > 90 || Math.abs(b) > 180) return null;
  return { lat: a, lng: b };
}

const CONFIG_CACHE_MS = 30_000;
/** The longest question one Ask turn takes (MESITA-6161): every character is
 *  model input. */
export const ASK_QUERY_MAX = 1000;

/** Whether the body is a turn that reaches a model: a question of 2 or more
 *  characters (an empty query is only the greeting). Pure. */
export function askQueryIsTurn(body: MemoBody): boolean {
  return (body.query ?? "").toString().trim().length >= 2;
}

/** The 429 when this member is over ask_turns_per_member_day, taken before
 *  OpenAI or Google is asked; null otherwise. The greeting (an empty query)
 *  costs nothing and takes no slot. A take that could not be asked lets the
 *  turn through (callerLimitRefusal): an outage never locks Ask. */
export function askTurnRefusal(admin: SupabaseClient, userId: string, body: MemoBody): Promise<Response | null> {
  if (!askQueryIsTurn(body)) return Promise.resolve(null);
  return callerLimitRefusal(admin, "consumer-memo-ask", "ask_turns_per_member_day", limitSubjectId(userId), {
    code: "limit",
    error: "You've asked a lot today. Try again later.",
  });
}
const LINE_DROPPED =
  "Hmm, my line dropped for a second — give it another try in a moment.";

/** One Ask turn: the greeting for an empty query, else Memo's answer. */
export async function askMemo(
  ctx: { env: EFEnv; admin: SupabaseClient },
  body: MemoBody,
): Promise<Response> {
  const { env, admin } = ctx;
  const query = (body.query ?? "").toString().trim();

  const data = createMemoData(env, "consumer-memo-ask", {
    cacheMs: CONFIG_CACHE_MS,
  });
  const configPromise = data.config();

  if (query.length === 0) {
    const cfg = await configPromise;
    return json({
      ok: true,
      greeting: cfg.greeting,
      answer: "",
      predictions: [],
      related: [],
    });
  }
  if (query.length < 2) {
    return json({ ok: false, code: "query_too_short", error: "Ask me something first." }, 400);
  }
  if (query.length > ASK_QUERY_MAX) {
    return json({ ok: false, code: "query_too_long", error: "That's too long. Ask in a few words." }, 400);
  }

  const openaiKey = Deno.env.get("OPENAI_KEY") ?? "";
  const history = sanitizeChatHistory(body.history);
  const anchor = anchorOf(body.latitude, body.longitude);
  const modelOf = (c: Awaited<typeof configPromise>) =>
    (c.model ?? DEFAULT_MODELS_CONFIG.memo.model!).trim();
  // The memo config and the Chat Agent overlap: the agent needs only the
  // model name from it, and reads Discovery's config meanwhile.
  const [cfg, places] = await Promise.all([
    configPromise,
    chatPlacesFor(admin, query, history, anchor, openaiKey, configPromise.then(modelOf)),
  ]);
  const system = resolveMemoSystemPrompt(cfg.instructions);
  const context = chatContextForModel(places, { hasAnchor: anchor !== null });
  const answer = await completeChatTurn({
    openaiKey,
    model: modelOf(cfg),
    system,
    // The place data is a message of its own, after the thread, never part
    // of the system prompt (MESITA-6175).
    context,
    history,
    query,
  });

  return json({
    ok: true,
    greeting: cfg.greeting,
    answer: toPlainText(answer && answer.length > 0 ? answer : LINE_DROPPED),
    predictions: [],
    // Follow-up chips: the client renders each item as a string. Memo
    // suggests none yet.
    related: [],
    // The places the pipelines handed Chat this turn, and why.
    places: places.map((p) => ({ id: p.id, slug: p.slug, name: p.name, why: p.why })),
  });
}

const toChatPlace = (why: ChatPlace["why"]) => (row: Record<string, unknown>): ChatPlace => ({
  id: String(row.id ?? ""),
  slug: typeof row.slug === "string" ? row.slug : null,
  name: String(row.name ?? ""),
  address: typeof row.address === "string" ? row.address : null,
  familyKeys: Array.isArray(row.family_keys) ? (row.family_keys as string[]) : [],
  rating: typeof row.google_stars_overall === "number" ? row.google_stars_overall : null,
  reviewCount: typeof row.google_review_count === "number" ? row.google_review_count : null,
  about: typeof row.description === "string" ? row.description.slice(0, 280) : null,
  distanceKm: typeof row.distance_km === "number" ? row.distance_km : null,
  why,
});

/** The pipelines Chat may call this turn, over Memo's one database client:
 *  each reads through its own pipeline module, read-only. */
function chatPipelines(
  admin: SupabaseClient,
  discovery: DiscoveryConfig,
  anchor: { lat: number; lng: number } | null,
  openaiKey: string,
): ChatPipelines {
  const limit = discovery.deep.limit;
  return {
    hasAnchor: anchor !== null,
    // Google's name is canonical (MESITA-2896): Text Search, kept where
    // Mesita holds the place.
    name: async (placeName) =>
      (await nameGooglePlaces(admin, discovery.map, discovery.general, placeName, anchor, limit))
        .map((row) => toChatPlace("name")(row as unknown as Record<string, unknown>)),
    area: async (families) =>
      ((await areaMesitaPlaces(admin, discovery, { center: anchor, families, limit })) ?? [])
        .map(toChatPlace("area")),
    deep: async (text, families) =>
      (await runDeepPipeline({ query: text, families, config: discovery.deep, ...deepDepsFor(admin, discovery.general, openaiKey) }))
        .places.map((p) => ({
          id: p.id,
          slug: p.slug,
          name: p.name,
          address: p.address,
          familyKeys: p.familyKeys,
          rating: p.rating,
          reviewCount: p.reviewCount,
          about: p.about,
          distanceKm: null,
          why: "deep" as const,
        })),
  };
}

/** The Chat Agent for this turn. Best effort: any failure leaves Chat
 *  answering from its prompt alone, never a failed turn. */
async function chatPlacesFor(
  admin: SupabaseClient,
  query: string,
  history: ReturnType<typeof sanitizeChatHistory>,
  anchor: { lat: number; lng: number } | null,
  openaiKey: string,
  modelPromise: Promise<string>,
): Promise<ChatPlace[]> {
  try {
    const [discovery, model] = await Promise.all([loadDiscoveryConfig(admin), modelPromise]);
    const result = await runChatAgent(
      query,
      () => extractChatIntent({ openaiKey, model, query, history }),
      chatPipelines(admin, discovery, anchor, openaiKey),
      // The operator's "Places handed to Chat" caps the whole list.
      discovery.deep.limit,
    );
    return result.places;
  } catch (err) {
    console.error("[consumer-memo-ask] chat agent:", err instanceof Error ? err.message : err);
    return [];
  }
}
