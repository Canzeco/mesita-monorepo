// admin-api-health-check · the post-call webhook probe (MESITA-5565).
//
// The ElevenLabs card proves the key and the credits. This one proves the
// way back: is webhook-elevenlabs-post-call accepting signed events? Three
// facts, each from where it lives:
//   · the secret      env ELEVENLABS_WEBHOOK_SECRET, or the one the sync saved
//                     in Vault (read here only to say it is there, MESITA-5623)
//   · the registration  read live from ElevenLabs and compared with the spec
//                     (URL, signed, enabled, both events), plus ElevenLabs'
//                     own record of its last failed delivery. The reads end
//                     at PROBE_TIMEOUT_MS, body included (MESITA-5620, MESITA-5639)
//   · the receipts    webhook_receipts: the last accepted event and anything
//                     refused in the last day
// A refused request is ElevenLabs' only if ElevenLabs also reports a failed
// delivery; the URL is public, so anyone can knock.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  firstKeyedSecret,
  PROBE_TIMEOUT_MS,
  ProbeTimeout,
  type ProbeSpec,
  timedFetch,
  type Verdict,
} from "./api-health-kit.ts";
import {
  POST_CALL_WEBHOOK,
  postCallDrift,
  postCallWebhookUrl,
  readPostCallState,
  selectedWebhook,
} from "../reservations/reservationist/post-call-webhook.ts";
import { AGENT_SECRET, readAgentSecret } from "../core/agent-secrets.ts";

const DAY_MS = 24 * 60 * 60 * 1000;

export type PostCallHealthInput = {
  secret: { env: boolean; stored: boolean };
  /** null drift = the workspace could not be read (`error` says why). */
  registration: { drift: string[] | null; error?: string; lastFailure: { code: number | null; atMs: number } | null };
  /** null = webhook_receipts could not be read. */
  receipts: { lastAcceptedMs: number | null; refused: Array<{ outcome: string; count: number; lastMs: number }> } | null;
};

function ago(ms: number, now: number): string {
  const mins = Math.max(0, Math.round((now - ms) / 60000));
  if (mins < 60) return `${mins} min ago`;
  if (mins < 48 * 60) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} d ago`;
}

/** The three facts as one verdict and one line. */
export function postCallHealth(input: PostCallHealthInput, now: number): { verdict: Verdict; detail: string } {
  const parts: string[] = [];
  let verdict: Verdict = "ok";
  const worse = (v: Verdict) => {
    if (v === "down" || (v === "degraded" && verdict === "ok")) verdict = v;
  };

  // 1 · The secret.
  if (input.secret.env || input.secret.stored) {
    parts.push(`Secret present (${input.secret.stored ? "saved by the sync" : "ELEVENLABS_WEBHOOK_SECRET"})`);
  } else {
    worse("down");
    parts.push("NO SECRET: every event is refused with 503");
  }

  // 2 · The registration.
  const reg = input.registration;
  if (reg.drift === null) {
    worse("degraded");
    parts.push(`registration UNVERIFIED (${reg.error ?? "ElevenLabs did not answer"})`);
  } else if (reg.drift.length > 0) {
    worse("down");
    parts.push(`NOT REGISTERED as the repo wants: ${reg.drift.join("; ")}. The agents deploy fixes it`);
  } else {
    parts.push(`registered to this project with ${POST_CALL_WEBHOOK.events.join(" + ")}`);
  }
  const failedToday = reg.lastFailure && now - reg.lastFailure.atMs <= DAY_MS ? reg.lastFailure : null;
  if (failedToday) {
    worse("degraded");
    parts.push(`ElevenLabs' last failed delivery: HTTP ${failedToday.code ?? "?"}, ${ago(failedToday.atMs, now)}`);
  }

  // 3 · The receipts.
  if (!input.receipts) {
    worse("degraded");
    parts.push("receipts UNVERIFIED (webhook_receipts not readable)");
  } else {
    if (input.receipts.lastAcceptedMs === null) {
      worse("degraded");
      parts.push("no signed event accepted in the last 30 days");
    } else {
      parts.push(`last accepted event ${ago(input.receipts.lastAcceptedMs, now)}`);
    }
    const refused = input.receipts.refused.filter((r) => now - r.lastMs <= DAY_MS && r.count > 0);
    if (refused.length === 0) {
      parts.push("nothing refused in the last day");
    } else {
      const list = refused.map((r) => `${r.count} × ${r.outcome} (last ${ago(r.lastMs, now)})`).join(", ");
      // ElevenLabs keeps its own record of a failed delivery. With none, and a
      // registration that could be read, the knock came from someone else.
      // A refusal that was Mesita's fault (no secret, or one it could not read) counts whoever knocked.
      const ours = refused.some((r) => r.outcome === "not_configured" || r.outcome === "config_read_failed");
      const theirs = failedToday || reg.drift === null || ours;
      if (theirs) worse("degraded");
      parts.push(
        theirs
          ? `refused in the last day: ${list}`
          : `refused in the last day: ${list}, not from ElevenLabs (it reports no failed delivery)`,
      );
    }
  }
  return { verdict, detail: `${parts.join(" · ")}.` };
}

/** ElevenLabs gives the time in unix seconds; tolerate milliseconds. */
function toMs(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return null;
  return v > 1e12 ? v : v * 1000;
}

async function readReceipts(admin: SupabaseClient, now: number): Promise<PostCallHealthInput["receipts"]> {
  const since = new Date(now - DAY_MS - 60 * 60 * 1000).toISOString();
  const [accepted, recent] = await Promise.all([
    admin.from("webhook_receipts").select("last_at").eq("webhook", POST_CALL_WEBHOOK.function)
      .eq("outcome", "accepted").order("last_at", { ascending: false }).limit(1),
    admin.from("webhook_receipts").select("outcome, count, last_at").eq("webhook", POST_CALL_WEBHOOK.function)
      .neq("outcome", "accepted").gte("hour", since),
  ]);
  if (accepted.error || recent.error) return null;
  const byOutcome = new Map<string, { outcome: string; count: number; lastMs: number }>();
  for (const row of (recent.data ?? []) as Array<{ outcome: string; count: number; last_at: string }>) {
    const lastMs = Date.parse(row.last_at);
    if (now - lastMs > DAY_MS) continue;
    const cur = byOutcome.get(row.outcome) ?? { outcome: row.outcome, count: 0, lastMs: 0 };
    byOutcome.set(row.outcome, { outcome: row.outcome, count: cur.count + row.count, lastMs: Math.max(cur.lastMs, lastMs) });
  }
  const last = (accepted.data ?? [])[0] as { last_at?: string } | undefined;
  return { lastAcceptedMs: last?.last_at ? Date.parse(last.last_at) : null, refused: [...byOutcome.values()] };
}

export const postCallWebhookProbe: ProbeSpec = {
  id: "elevenlabs-post-call-webhook",
  label: "ElevenLabs post-call webhook",
  impact: "How a reservation call ends. Without it a finished call waits up to 30 minutes for the cron",
  envKeys: ["ELEVENLABS_WEBHOOK_SECRET", "ELEVENLABS_KEY", "ELEVEN_KEY"],
  run: async (keys, ctx) => {
    const now = Date.now();
    // A read that fails counts as no saved secret: the card must not say one is there.
    const saved = await readAgentSecret(ctx.admin, AGENT_SECRET.postCall);
    const stored = saved.ok ? { id: saved.ref, secret: saved.secret } : { id: "", secret: "" };

    const registration: PostCallHealthInput["registration"] = { drift: null, lastFailure: null };
    let selectedId: string | null = null;
    const key = firstKeyedSecret(keys, ["ELEVENLABS_KEY", "ELEVEN_KEY"], (v) => v.startsWith("sk_"));
    if (!key?.startsWith("sk_")) {
      registration.error = "no ElevenLabs key";
    } else {
      // Both reads share the probe's deadline: a silent ElevenLabs is "unverified", not a hung card.
      // A timeout is the probe's own deadline ending a read, never a word in
      // ElevenLabs' error: elFetch keeps only the text (MESITA-5639).
      // One flag per read: the two run together and the error shown is one
      // read's, so a read that stalled must not rename the other's real HTTP
      // error (MESITA-5852). elFetch hands a thrown error's message on as is.
      const timedOut = new Map<string, string>();
      const read = await readPostCallState(key, async (url, init) => {
        try {
          return await timedFetch(url, init);
        } catch (err) {
          if (err instanceof ProbeTimeout) timedOut.set(new URL(url).pathname, err.message);
          throw err;
        }
      });
      if (!read.ok) {
        registration.error = [...timedOut.values()].includes(read.error)
          ? `ElevenLabs did not answer within ${PROBE_TIMEOUT_MS / 1000}s`
          : read.error.slice(0, 160);
      } else {
        registration.drift = postCallDrift(read.state, postCallWebhookUrl(ctx.supabaseUrl));
        selectedId = read.state.selectedId;
        const hook = selectedWebhook(read.state);
        const atMs = toMs(hook?.most_recent_failure_timestamp);
        if (atMs !== null) registration.lastFailure = { code: hook?.most_recent_failure_error_code ?? null, atMs };
      }
    }

    const health = postCallHealth({
      secret: {
        env: (keys.ELEVENLABS_WEBHOOK_SECRET ?? "").trim() !== "",
        // The saved secret opens the door only for the webhook it was minted for.
        stored: !!stored.secret && (selectedId === null || stored.id === selectedId),
      },
      registration,
      receipts: await readReceipts(ctx.admin, now),
    }, now);
    return {
      res: new Response(JSON.stringify(health), { status: 200 }),
      verdict: (b) => (b as { verdict: Verdict }).verdict,
      detail: (b) => (b as { detail: string }).detail,
    };
  },
};
