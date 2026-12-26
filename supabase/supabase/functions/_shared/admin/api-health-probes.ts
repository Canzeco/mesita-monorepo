// admin-api-health-check · the per-provider probes (MESITA-5448): one
// entry per third-party API Mesita depends on.

import { renderWorkspaceName } from "./api-health-render-owners.ts";
import { inactiveAccountLine, twilioFailureDetail } from "./api-health-twilio-failure.ts";
import { elevenLabsProbe } from "./api-health-elevenlabs.ts";
import { postCallWebhookProbe } from "./api-health-post-call-webhook.ts";
import { moneyLabel } from "../core/money-label.ts";
import { paymentsLivemode, paymentsStripeKey } from "../integrations/stripe/stripe.ts";
import {
  firstKey,
  num,
  numAny,
  type ProbeSpec,
  str,
  timedFetch,
} from "./api-health-kit.ts";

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
  elevenLabsProbe,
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
