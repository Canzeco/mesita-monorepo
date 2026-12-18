// admin-api-health-check · the per-provider probes (MESITA-5448): one
// entry per third-party API Mesita depends on.

import { renderWorkspaceName } from "./api-health-render-owners.ts";
import { inactiveAccountLine, twilioFailureDetail } from "./api-health-twilio-failure.ts";
import { postCallWebhookProbe } from "./api-health-post-call-webhook.ts";
import { moneyLabel } from "../core/money-label.ts";
import { paymentsLivemode, paymentsStripeKey } from "../integrations/stripe/stripe.ts";
import {
  errorLine,
  firstKey,
  firstKeyedSecret,
  num,
  numAny,
  type ProbeSpec,
  str,
  timedFetch,
} from "./api-health-kit.ts";

// A quota-killed call older than this is treated as history, not as proof the
// account is still dry — the operator may have topped up in between.
const STALE_CALL_MINS = 30;

// ─── The probe registry ──────────────────────────────────────────────────────
//
// Each entry is fully self-contained: it knows its own keys, its own endpoint,
// and how to turn that vendor's bespoke response into one line of English.
// Adding a vendor means adding one entry here and the same impact sentence in
// web-admin billing-test/catalog.ts. The card draws the catalog until a probe
// returns, then this payload's impact. The two sentences are one list.

export const PROBES: ProbeSpec[] = [
  {
    id: "firecrawl",
    label: "Firecrawl",
    impact:
      "Enricher link candidates (3 · Links) — fails soft, returns no links",
    envKeys: ["FIRECRAWL_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["FIRECRAWL_KEY"])!;
      const res = await timedFetch(
        "https://api.firecrawl.dev/v2/team/credit-usage",
        { headers: { Authorization: `Bearer ${key}` } },
      );
      // Firecrawl v2 docs ship camelCase (`remainingCredits`); older payloads
      // and some internal commits still use snake_case. Accept either — the
      // page's whole job is the balance, so a shape miss must not read as
      // "Throttled / UNVERIFIED" on a healthy account.
      const remainingOf = (b: unknown) =>
        numAny(b, [
          ["data", "remainingCredits"],
          ["data", "remaining_credits"],
        ]);
      return {
        res,
        // "Key accepted" is not a balance. If the credit number is missing the
        // page cannot answer the question it exists to answer, so say so.
        verdict: (b) => (remainingOf(b) === null ? "degraded" : null),
        detail: (b) => {
          const remaining = remainingOf(b);
          return remaining === null
            ? "Key accepted, but balance UNVERIFIED — no credit figure in the response."
            : `${remaining.toLocaleString()} credits remaining.`;
        },
      };
    },
  },
  {
    id: "apify",
    label: "Apify",
    impact: "Enricher Instagram/actor scraping",
    envKeys: ["APIFY_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["APIFY_KEY"])!;
      const auth = { headers: { Authorization: `Bearer ${key}` } };
      const res = await timedFetch("https://api.apify.com/v2/users/me", auth);

      // /users/me proves the token, not the money. Spend lives on the usage
      // endpoint; without it a drained account reads "Healthy".
      let spend: string | null = null;
      let spendUnknown = true;
      if (res.ok) {
        try {
          const u = await timedFetch("https://api.apify.com/v2/users/me/usage/monthly", auth);
          if (u.ok) {
            const b = await u.json();
            const used = num(b, "data", "totalUsageCreditsUsdBeforeVolumeDiscount") ??
              num(b, "data", "monthlyUsageUsd");
            if (used !== null) {
              spend = `${moneyLabel(Math.round(used * 100), "USD")} used this month`;
              spendUnknown = false;
            }
          }
        } catch {
          // best-effort
        }
      }

      return {
        res,
        verdict: () => (spendUnknown ? "degraded" : null),
        detail: (b) => {
          const plan = str(b, "data", "plan", "id");
          const user = str(b, "data", "username");
          const head = [user && `user ${user}`, plan && `plan ${plan}`]
            .filter(Boolean).join(" · ") || "Key accepted";
          return `${head} · ${spend ?? "spend UNVERIFIED"}.`;
        },
      };
    },
  },
  {
    id: "twilio",
    label: "Twilio",
    impact: "Phone OTP — the ONLY consumer sign-in. Dead key = nobody logs in",
    envKeys: ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN"],
    run: async (keys) => {
      const sid = firstKey(keys, ["TWILIO_ACCOUNT_SID"])!;
      const token = firstKey(keys, ["TWILIO_AUTH_TOKEN"])!;
      const res = await timedFetch(
        `https://api.twilio.com/2010-04-01/Accounts/${
          encodeURIComponent(sid)
        }.json`,
        { headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}` } },
      );
      // An account reads "active" at $0.00 — and then every OTP silently fails
      // and nobody can sign in. Status is not money; fetch the balance.
      let balance: string | null = null;
      let balanceUnknown = true;
      let broke = false;
      if (res.ok) {
        try {
          const bal = await timedFetch(
            `https://api.twilio.com/2010-04-01/Accounts/${
              encodeURIComponent(sid)
            }/Balance.json`,
            { headers: { Authorization: `Basic ${btoa(`${sid}:${token}`)}` } },
          );
          if (bal.ok) {
            const b = await bal.json();
            const raw = str(b, "balance");
            const cur = str(b, "currency") ?? "";
            const amount = raw === null ? null : Number(raw);
            if (amount !== null && Number.isFinite(amount)) {
              balance = cur ? moneyLabel(Math.round(amount * 100), cur) : amount.toFixed(2);
              balanceUnknown = false;
              broke = amount <= 0;
            }
          }
        } catch {
          // best-effort
        }
      }

      // A parent's credentials can still READ a suspended subaccount: 200,
      // status "suspended". That is the same outage as the 401 below.
      const inactive = (b: unknown) => {
        const status = str(b, "status");
        return status !== null && status !== "active";
      };

      return {
        res,
        verdict: (b) =>
          inactive(b) || broke ? "down" : (balanceUnknown ? "degraded" : null),
        // Twilio 401s every request from an inactive account, in words that
        // read like a bad key — say which one it actually is (MESITA-2097).
        failDetail: twilioFailureDetail,
        detail: (b) => {
          const status = str(b, "status");
          if (inactive(b)) return inactiveAccountLine(`account ${status}.`);
          const type = str(b, "type");
          const head = [status && `account ${status}`, type]
            .filter(Boolean).join(" · ") || "Key accepted";
          if (broke) return `${head} · NO BALANCE (${balance}) — OTP sign-in will fail.`;
          return `${head} · ${
            balance ? `balance ${balance}` : "balance UNVERIFIED"
          }.`;
        },
      };
    },
  },
  {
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
  },
  // The way back from a call (MESITA-5565): secret, registration, receipts.
  postCallWebhookProbe,
  {
    id: "openai",
    label: "OpenAI",
    impact: "Enricher text, vision and embeddings, and Memo",
    envKeys: ["OPENAI_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["OPENAI_KEY"])!;
      const res = await timedFetch("https://api.openai.com/v1/models", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return {
        res,
        // OpenAI exposes no unbilled balance endpoint, so this can only ever
        // prove the key. Say that outright instead of implying a green wallet.
        detail: (b) => {
          const data = (b as { data?: unknown[] } | null)?.data;
          const head = Array.isArray(data)
            ? `Key accepted — ${data.length} models visible`
            : "Key accepted";
          return `${head} · balance not exposed by OpenAI (key-only check).`;
        },
      };
    },
  },
  {
    id: "perplexity",
    label: "Perplexity",
    impact:
      "Enricher Scout (2 · Serp) and Resolver (3 · Links). Memo has no web leg.",
    envKeys: ["PERPLEXITY_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["PERPLEXITY_KEY"])!;
      // No unbilled auth endpoint exists — the cheapest honest proof that the
      // key still works is a tiny completion. Sonar rejects max_tokens < 16
      // with HTTP 400, so 16 is the floor; disable_search keeps the spend to
      // the completion itself (no web search unit).
      const res = await timedFetch(
        "https://api.perplexity.ai/chat/completions",
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${key}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "sonar",
            max_tokens: 16,
            disable_search: true,
            messages: [{ role: "user", content: "ping" }],
          }),
        },
      );
      return {
        res,
        detail: (b) => {
          const model = str(b, "model");
          return model ? `Key accepted — ${model} answered.` : "Key accepted.";
        },
      };
    },
  },
  {
    id: "google-places",
    label: "Google Places",
    impact:
      "Identity spine for places and the Enricher, and Discovery (Name: Autocomplete, Text Search, Place Details)",
    envKeys: ["GMP_KEY", "SUPA_GMP_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["GMP_KEY", "SUPA_GMP_KEY"])!;
      // Places v1 bills per request; a single field-masked Text Search is the
      // smallest billable unit that still proves the key and its restrictions.
      const res = await timedFetch(
        "https://places.googleapis.com/v1/places:searchText",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": key,
            "X-Goog-FieldMask": "places.id",
          },
          body: JSON.stringify({ textQuery: "cafe", maxResultCount: 1 }),
        },
      );
      return {
        res,
        detail: (b) => {
          const places = (b as { places?: unknown[] } | null)?.places;
          return Array.isArray(places)
            ? `Key accepted — ${places.length} result(s).`
            : "Key accepted.";
        },
      };
    },
  },
  {
    id: "render",
    label: "Render",
    impact:
      "Enrichment workflow host. A rejected key means no enrich run can start",
    envKeys: ["RENDER_KEY", "RENDER_API_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["RENDER_KEY", "RENDER_API_KEY"])!;
      // GET /owners is account metadata. Render does not bill it, and it
      // proves the key can see the workspace the workflow will run in.
      const res = await timedFetch("https://api.render.com/v1/owners", {
        headers: {
          Accept: "application/json",
          Authorization: `Bearer ${key}`,
        },
      });
      return {
        res,
        detail: (b) => {
          const name = renderWorkspaceName(b);
          return name ? `Key accepted. Workspace: ${name}.` : "Key accepted.";
        },
      };
    },
  },
  // ── MESITA-7329: the four providers Ping did not ask ────────────────────
  {
    id: "stripe",
    label: "Stripe",
    impact: "Every payment: Buy Credits, Pay Bill, Add a place and Premier. A rejected key means nobody can pay",
    envKeys: ["STRIPE_SECRET_KEY_LIVE", "STRIPE_SECRET_KEY_TEST"],
    run: async (keys) => {
      // The key payments run on now (PAYMENTS_STRIPE_MODE); when live is
      // asked for and not allowed that is null, and the probe falls back to
      // whichever key is set so the card still says which universe answered.
      const key = paymentsStripeKey() ?? firstKey(keys, ["STRIPE_SECRET_KEY_LIVE", "STRIPE_SECRET_KEY_TEST"])!;
      // GET /v1/balance reads; Stripe does not bill it and it moves nothing.
      const res = await timedFetch("https://api.stripe.com/v1/balance", {
        headers: { Authorization: `Bearer ${key}` },
      });
      return {
        res,
        detail: (b) => {
          const live = (b as { livemode?: unknown } | null)?.livemode;
          const mode = live === true ? "live mode" : live === false ? "test mode" : "mode UNVERIFIED";
          return `Key accepted, ${mode}. Payments are set to ${paymentsLivemode() ? "live" : "test"}.`;
        },
        // The key that answered must be the universe payments are set to.
        verdict: (b) => ((b as { livemode?: unknown } | null)?.livemode === paymentsLivemode() ? null : "degraded"),
      };
    },
  },
  {
    id: "foursquare",
    label: "Foursquare",
    impact: "The Foursquare score signal and the Foursquare step of Create and Deep Update. Fails soft: the place builds without it",
    envKeys: ["FOURSQUARE_KEY", "FOURSQUARE_SERVICE_KEY", "FSQ_SERVICE_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["FOURSQUARE_KEY", "FOURSQUARE_SERVICE_KEY", "FSQ_SERVICE_KEY"])!;
      // One search for one row: the smallest call that proves the key and
      // the Places API version the Enricher sends.
      const res = await timedFetch(
        "https://places-api.foursquare.com/places/search?query=cafe&ll=25.6515,-100.2895&limit=1&fields=fsq_place_id",
        { headers: { Authorization: `Bearer ${key}`, "X-Places-Api-Version": "2025-06-17", Accept: "application/json" } },
      );
      return {
        res,
        detail: (b) => {
          const rows = (b as { results?: unknown[] } | null)?.results;
          return Array.isArray(rows) ? `Key accepted. ${rows.length} result(s).` : "Key accepted.";
        },
      };
    },
  },
  {
    id: "email",
    label: "Email (Resend)",
    impact: "Team invites and the owner's credit-line decision email. Without it those are skipped; nothing else breaks",
    envKeys: ["EMAIL_API_KEY"],
    run: async (keys) => {
      const key = firstKey(keys, ["EMAIL_API_KEY"])!;
      // GET /domains sends nothing. A key that may only send answers 401
      // `restricted_api_key`: that key is valid, so it reads as accepted.
      const res = await timedFetch("https://api.resend.com/domains", {
        headers: { Authorization: `Bearer ${key}` },
      });
      let answer = res;
      if (res.status === 401) {
        const raw = await res.text();
        answer = raw.includes("restricted_api_key")
          ? new Response(JSON.stringify({ restricted: true }), { status: 200 })
          : new Response(raw, { status: 401 });
      }
      const from = (keys.EMAIL_FROM ?? "").trim();
      return {
        res: answer,
        // A key with no sender address sends nothing (sendEmail skips).
        verdict: () => (from ? null : "degraded"),
        detail: (b) => {
          const body = b as { restricted?: boolean; data?: Array<{ name?: string; status?: string }> } | null;
          const sender = from ? `Sends as ${from}.` : "EMAIL_FROM is not set, so nothing is sent.";
          if (body?.restricted) return `Sending-only key accepted. ${sender}`;
          const domains = (body?.data ?? []).map((d) => `${d.name} ${d.status}`).join(", ");
          return `Key accepted. ${domains ? `Domains: ${domains}. ` : ""}${sender}`;
        },
      };
    },
  },
  {
    id: "expo-push",
    label: "Expo push",
    impact: "Every push notification to the phone app. Down means guests are told nothing",
    // Expo's push service takes no key from Mesita.
    envKeys: [],
    run: async () => {
      // Asking for no receipts sends nothing and proves the service answers.
      const res = await timedFetch("https://exp.host/--/api/v2/push/getReceipts", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ ids: [] }),
      });
      return { res, detail: () => "The push service answered. It takes no key." };
    },
  },
];
