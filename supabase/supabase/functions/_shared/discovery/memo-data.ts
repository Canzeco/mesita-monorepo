// memo-data.ts — Memo's route to Mesita config.
//
// THE INVARIANT: Memo reads Mesita data through closed, named paths only, and
// no other Memo code path touches Postgres:
//
//   config()       → internal-memo-config-get (this client)
//   the pipelines  → consumer-memo-ask runs the Chat Agent above them
//                    (MESITA-2327, MESITA-2339) with one client, used only
//                    by the named modules chat-wiring.ts and memo-ask.ts
//                    call. The pipelines only read places: the Name lane
//                    (`nameGooglePlaces`, Google Text Search, MESITA-2896) and Area's Mesita scope
//                    (`areaMesitaPlaces`) through `readPlaces` (place-read.ts),
//                    Deep (`deepDepsFor`) through the `deep_knn` function
//
// Why, when Memo already runs inside Supabase with a service-role client: a
// service-role client is a general query capability — Memo holding one means
// every future tool is one `.from()` away from a table nobody audited. Routing
// through named endpoints makes Memo's data surface a closed set you can
// enumerate. Each EF owns its own SELECT and projects to a public shape, so the
// whitelist lives at the source instead of in the agent that consumes it.
//
// Failure policy matches the rest of Memo: a data EF that errors degrades the
// answer, it never sinks it. Every method returns an empty/neutral value and
// logs — the concierge stays up.

import type { EFEnv } from "../core/auth.ts";
import { invokeInternalCaller } from "../core/internal.ts";
import { createTtlCache } from "./memo-cache.ts";

type MemoConfigResult = {
  // Memo's opener from memo_config.greeting, or null when blank/unreadable.
  greeting: string | null;
  // Saved persona override, or null to use the in-code default (memo-prompt.ts).
  instructions: string | null;
  // Saved OpenAI model, or null for the caller's default.
  model: string | null;
};

type MemoData = {
  // Operator-tunable greeting + persona + model.
  config(): Promise<MemoConfigResult>;
};

// ── The read-through cache ─────────────────────────────────────────────
//
// Routing through an EF turned an in-process read into a network hop on the
// consumer's SYNCHRONOUS chat path. config() reads the app_config singleton: an
// operator edits it maybe a few times a week, and every turn was re-reading it.
//
// Module scope, so entries survive across requests in a warm isolate and vanish
// with it. Opt-in per caller (see MemoDataOptions.cacheMs).
const CONFIG_CACHE = createTtlCache<MemoConfigResult>();

type MemoDataOptions = {
  // TTL for the config read, in ms. Omit or 0 to always hit the endpoint. Keep
  // it short: this trades staleness for a hop, and an operator editing Memo's
  // persona should see it take effect promptly.
  cacheMs?: number;
};

// `callerName` is the natural EF asking on Memo's behalf (consumer-memo-ask).
// It rides the X-Internal-Caller header so the data EFs can attribute every read.
export function createMemoData(
  env: EFEnv,
  callerName: string,
  opts?: MemoDataOptions,
): MemoData {
  const ttl = opts?.cacheMs ?? 0;

  async function call<T>(
    fn: string,
    body: unknown,
  ): Promise<T | null> {
    const res = await invokeInternalCaller<T>(env, callerName, fn, body);
    if (!res.ok) {
      console.error(`[memo-data] ${fn}: ${res.error}`);
      return null;
    }
    return res.data;
  }

  return {
    async config() {
      const cached = CONFIG_CACHE.get(env.url, ttl);
      if (cached.hit) return cached.value;

      const data = await call<{
        greeting?: unknown;
        instructions?: unknown;
        model?: unknown;
      }>("internal-memo-config-get", {});

      const greeting = typeof data?.greeting === "string"
        ? data.greeting.trim()
        : "";
      const instructions = typeof data?.instructions === "string"
        ? data.instructions.trim()
        : "";
      const model = typeof data?.model === "string" ? data.model.trim() : "";
      const result: MemoConfigResult = {
        greeting: greeting.length > 0 ? greeting : null,
        instructions: instructions.length > 0 ? instructions : null,
        model: model.length > 0 ? model : null,
      };

      // Only cache a real read. Caching the degraded result would pin Memo to
      // its in-code default persona for the whole TTL after a single blip.
      if (data !== null) CONFIG_CACHE.set(env.url, result, ttl);
      return result;
    },
  };
}
