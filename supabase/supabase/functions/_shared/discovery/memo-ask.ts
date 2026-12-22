// consumer-memo-ask's turn (MESITA-5448): the memo config, the model with
// the chat's tools (MESITA-7163, chat-tools.ts) and the reply, once the index
// has let a member in and parsed the body.

import { json } from "../core/http.ts";
import { callerLimitRefusal, limitHashKey, type LimitSubject, limitSubjectHash, limitSubjectId } from "../core/limits.ts";
import type { EFEnv } from "../core/auth.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { CHAT_TOOLS, newToolState, runChatTool, VISITOR_TOOLS } from "./chat-tools.ts";
import { chatFacts, chatToolDeps, namedPlaces, seenPlaceIds } from "./chat-wiring.ts";
import { resolveMemoSystemPrompt } from "./memo-prompt.ts";
import { createMemoData } from "./memo-data.ts";
import { DEFAULT_MODELS_CONFIG } from "../core/models-config.ts";
import { completeChatTurn, sanitizeChatHistory, VISITOR_CHAR_BUDGET } from "./memo-openai-turn.ts";
import { toPlainText } from "./memo-text.ts";

export type MemoBody = {
  query?: string;
  history?: unknown;
  /** The guest's location, when they shared it (Area's anchor). */
  latitude?: unknown;
  longitude?: unknown;
  /** The places this chat already named, by id: "book it" has an it. */
  seen?: unknown;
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
const ASK_QUERY_MAX = 1000;

/** Whether the body is a turn that reaches a model: a question of 2 or more
 *  characters (an empty query is only the greeting). Pure. */
function askQueryIsTurn(body: MemoBody): boolean {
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

/** The same for a visitor with no account (MESITA-7170): their address's
 *  slot, then one of every visitor's together, so many addresses cannot run
 *  the bill up either. */
export async function askVisitorRefusal(admin: SupabaseClient, address: LimitSubject | null, body: MemoBody): Promise<Response | null> {
  if (!askQueryIsTurn(body)) return null;
  const refusal = { code: "limit", error: "You've asked a lot today. Try again later." };
  return await callerLimitRefusal(admin, "consumer-memo-ask", "ask_turns_per_visitor_day", address, refusal) ??
    await callerLimitRefusal(admin, "consumer-memo-ask", "ask_turns_visitors_day", await limitSubjectHash(limitHashKey(), "all"), refusal);
}

const LINE_DROPPED =
  "Hmm, my line dropped for a second — give it another try in a moment.";

/** One Ask turn: the greeting for an empty query, else Memo's answer. */
export async function askMemo(
  ctx: { env: EFEnv; admin: SupabaseClient; user: { id: string } | null },
  body: MemoBody,
): Promise<Response> {
  const { env, admin, user } = ctx;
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
  const history = sanitizeChatHistory(body.history, user ? undefined : VISITOR_CHAR_BUDGET);
  const anchor = anchorOf(body.latitude, body.longitude);
  const state = newToolState();
  const [cfg, deps] = await Promise.all([
    configPromise,
    chatToolDeps(admin, user?.id ?? null, anchor, openaiKey),
  ]);
  const answer = await completeChatTurn({
    openaiKey,
    model: (cfg.model ?? DEFAULT_MODELS_CONFIG.memo.model!).trim(),
    system: resolveMemoSystemPrompt(cfg.instructions, user === null, deps.bookingOff),
    // The turn's facts are a message of their own, after the thread, never
    // part of the system prompt (MESITA-6175).
    context: await chatFacts(deps, state, seenPlaceIds(body.seen)),
    history,
    query,
    tools: user ? CHAT_TOOLS : VISITOR_TOOLS,
    runTool: (name, args) => runChatTool(deps, state, name, args),
  });

  return json({
    ok: true,
    greeting: cfg.greeting,
    answer: toPlainText(answer && answer.length > 0 ? answer : LINE_DROPPED),
    predictions: [],
    // Follow-up chips: the client renders each item as a string. Memo
    // suggests none yet.
    related: [],
    // The places the answer names, for their cards and the next turn's `seen`.
    places: answer ? namedPlaces(state, answer) : [],
    // A table to ask for, change or cancel: a card. Only the guest's tap on it
    // sends anything, through the reservation's own door.
    proposal: answer ? state.proposal : null,
  });
}
