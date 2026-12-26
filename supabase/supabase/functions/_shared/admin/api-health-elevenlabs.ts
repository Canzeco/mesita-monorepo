// admin-api-health-check · the ElevenLabs probe, one entry of PROBES in
// api-health-probes.ts. It proves the key, the agent fleet, the quota when the
// key may read it, and whether the last real call was killed for quota. The
// way back from a call is api-health-post-call-webhook.ts.

import {
  errorLine,
  firstKeyedSecret,
  num,
  type ProbeSpec,
  str,
  timedFetch,
} from "./api-health-kit.ts";

// A quota-killed call older than this is treated as history, not as proof the
// account is still dry — the operator may have topped up in between.
const STALE_CALL_MINS = 30;

export const elevenLabsProbe: ProbeSpec = {
  id: "elevenlabs",
  label: "ElevenLabs",
  impact: "Reservationist voice agents (a1–a4)",
  envKeys: ["ELEVENLABS_KEY", "ELEVEN_KEY"],
  run: async (keys) => {
    // ElevenLabs API keys start with `sk_`. A common dashboard mistake is
    // pasting the key *id* (shown in the table) into ELEVENLABS_KEY while
    // the real sk_ value lives under ELEVEN_KEY (or vice versa) — prefer
    // the one that looks like a key so the probe matches the product.
    const key = firstKeyedSecret(
      keys,
      ["ELEVENLABS_KEY", "ELEVEN_KEY"],
      (v) => v.startsWith("sk_"),
    )!;
    if (!key.startsWith("sk_")) {
      // Don't bother the vendor — the secret is the wrong kind of string.
      // Surface a synthetic 400 that the page already knows how to render.
      return {
        res: new Response(
          JSON.stringify({
            detail: {
              type: "authentication_error",
              message:
                "Secret looks like an API key ID, not an API key. ElevenLabs keys start with 'sk_' — paste the secret value shown when the key was created/rotated into ELEVENLABS_KEY (or ELEVEN_KEY).",
            },
          }),
          { status: 400 },
        ),
        detail: (b) => errorLine(b, ""),
      };
    }
    const headers = { "xi-api-key": key };

    // Probe the capability Mesita actually depends on — the ConvAI agent
    // fleet — NOT /v1/user/subscription. ElevenLabs keys carry per-scope
    // permissions, and an agents-scoped key without `user_read` 401s on the
    // account endpoint while working perfectly for every call the product
    // makes. Reading the account first made a healthy key look like a dead
    // vendor (MESITA-826).
    const res = await timedFetch(
      "https://api.elevenlabs.io/v1/convai/agents?page_size=100",
      { headers },
    );

    // Quota, best-effort: an agents-scoped key 401s here.
    let quota: string | null = null;
    let quotaHidden = false;
    if (res.ok) {
      try {
        const sub = await timedFetch(
          "https://api.elevenlabs.io/v1/user/subscription",
          { headers },
        );
        if (sub.ok) {
          const b = await sub.json();
          const used = num(b, "character_count");
          const limit = num(b, "character_limit");
          const tier = str(b, "tier");
          const chars = used !== null && limit !== null
            ? `${used.toLocaleString()}/${limit.toLocaleString()} chars`
            : null;
          quota =
            [tier && `tier ${tier}`, chars].filter(Boolean).join(" · ") ||
            null;
        } else if (sub.status === 401 || sub.status === 403) {
          quotaHidden = true;
          quota = "quota hidden (key lacks user_read)";
        }
      } catch {
        quotaHidden = true;
      }
    }

    // THE CHECK THAT MATTERS. On 2026-08-04 this card read "Healthy" while
    // every reservation call was being killed the instant the guest answered:
    // `/convai/agents` answers fine with an exhausted balance, and the quota
    // leg was invisible because the key lacks `user_read`. So ask the only
    // question that can't be faked — did the LAST REAL CALL survive? A
    // conversation carries `metadata.error.code 1002` / a quota
    // termination_reason when the account is out of credits, and the
    // conversations endpoint is readable by an agents-scoped key.
    let lastCallFailure: string | null = null;
    let lastCallFailureStale = false;
    if (res.ok) {
      try {
        const conv = await timedFetch(
          "https://api.elevenlabs.io/v1/convai/conversations?page_size=1",
          { headers },
        );
        if (conv.ok) {
          const list = (await conv.json()) as {
            conversations?: Array<{ conversation_id?: string }>;
          };
          const id = list.conversations?.[0]?.conversation_id;
          if (id) {
            const one = await timedFetch(
              `https://api.elevenlabs.io/v1/convai/conversations/${
                encodeURIComponent(id)
              }`,
              { headers },
            );
            if (one.ok) {
              const c = (await one.json()) as {
                metadata?: {
                  error?: { code?: number; reason?: string };
                  termination_reason?: string;
                  charging?: { tier?: string };
                  start_time_unix_secs?: number;
                };
              };
              const err = c.metadata?.error;
              const reason = c.metadata?.termination_reason ?? "";
              if (err?.code === 1002 || /quota/i.test(reason)) {
                // TIMESTAMP IT. This is the LAST call, not a live balance —
                // after a top-up the newest conversation is still the old
                // failure, so an untimed "OUT OF CREDITS" keeps screaming
                // long after the account has been paid up. Old evidence is
                // a warning to go retest, not proof the account is dry.
                const startedSecs = c.metadata?.start_time_unix_secs ?? null;
                const ageMins = startedSecs
                  ? Math.round((Date.now() / 1000 - startedSecs) / 60)
                  : null;
                lastCallFailureStale = ageMins === null ? false : ageMins > STALE_CALL_MINS;
                const when = ageMins === null
                  ? "at an unknown time"
                  : ageMins < 60
                  ? `${ageMins} min ago`
                  : `${Math.round(ageMins / 60)} h ago`;
                lastCallFailure = lastCallFailureStale
                  ? `Last call (${when}) was killed for quota — may be STALE if you have since topped up. Place a test call to confirm.`
                  : `OUT OF CREDITS — last call (${when}) killed on answer: ${
                    (err?.reason ?? reason).slice(0, 80)
                  }`;
              }
              if (!quota && c.metadata?.charging?.tier) {
                quota = `tier ${c.metadata.charging.tier}`;
              }
            }
          }
        }
      } catch {
        // Best-effort: never let this leg crash the probe.
      }
    }

    return {
      res,
      // A reachable fleet is not a working one. Out of credits = down; a key
      // that can't show the balance is degraded, not healthy, because the
      // balance is precisely what this page promises to report.
      // Fresh quota kill = down. Stale one = degraded: worth chasing, but it
      // is history, and calling history an outage is how a card lies twice.
      verdict: () =>
        lastCallFailure
          ? (lastCallFailureStale ? "degraded" : "down")
          : (quotaHidden ? "degraded" : null),
      detail: (b) => {
        if (lastCallFailure) return lastCallFailure;
        const agents = (b as { agents?: unknown[] } | null)?.agents;
        const head = Array.isArray(agents)
          ? `${agents.length} agent(s) visible`
          : "Key accepted";
        const tail = quotaHidden
          ? "balance UNVERIFIED — grant user_read to the key to see it"
          : quota;
        return [head, tail].filter(Boolean).join(" · ") + ".";
      },
    };
  },
};
