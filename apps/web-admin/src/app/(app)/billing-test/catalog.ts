// Shared shape for the Billing Test page. Mirrors what
// admin-api-health-check returns, plus the coercion the client needs so a
// half-shaped EF response renders instead of throwing.

const VERDICTS = ["ok", "degraded", "down", "unconfigured"] as const;
export type Verdict = (typeof VERDICTS)[number];
const isVerdict = (v: unknown): v is Verdict =>
  (VERDICTS as readonly unknown[]).includes(v);

export type ProbeResult = {
  id: string;
  label: string;
  impact: string;
  verdict: Verdict;
  envKeys: string[];
  httpStatus: number | null;
  latencyMs: number | null;
  detail: string;
};

/**
 * The providers the page can offer before it has ever heard from the EF.
 * Impact sentences are the same words as PROBES in admin-api-health-check:
 * the card draws this copy until a probe returns, then the payload's impact.
 * The page must be able to render its cards (and its Run buttons) while the
 * probe backend is unreachable.
 *
 * There is no free/paid split here on purpose: two of these vendors expose no
 * unbilled endpoint that proves a key still works, so probing them costs a
 * token or a request unit — a rounding error against not knowing which vendor
 * went dark. One button runs the lot: it names no id, so the EF runs its whole
 * PROBES registry, and a probe this list does not know still gets its own card
 * from the response. This list is only the cards drawn before the first run.
 */
export const KNOWN_PROBES: ReadonlyArray<{
  id: string;
  label: string;
  impact: string;
}> = [
  {
    id: "firecrawl",
    label: "Firecrawl",
    impact: "Enricher link candidates (3 · Links) — fails soft, returns no links",
  },
  { id: "apify", label: "Apify", impact: "Enricher Instagram/actor scraping" },
  {
    id: "twilio",
    label: "Twilio",
    impact: "Phone OTP — the ONLY consumer sign-in. Dead key = nobody logs in",
  },
  {
    id: "elevenlabs",
    label: "ElevenLabs",
    impact: "Reservationist voice agents (a1–a4)",
  },
  {
    id: "elevenlabs-post-call-webhook",
    label: "ElevenLabs post-call webhook",
    impact: "How a reservation call ends. Without it a finished call waits up to 30 minutes for the cron",
  },
  {
    id: "openai",
    label: "OpenAI",
    impact: "Enricher text, vision and embeddings, and Memo",
  },
  {
    id: "perplexity",
    label: "Perplexity",
    impact: "Enricher Scout (2 · Serp) and Resolver (3 · Links). Memo has no web leg.",
  },
  {
    id: "google-places",
    label: "Google Places",
    impact:
      "Identity spine for places and the Enricher, and Discovery (Name: Autocomplete, Text Search, Place Details)",
  },
  {
    id: "render",
    label: "Render",
    impact:
      "Enrichment workflow host. A rejected key means no enrich run can start",
  },
  {
    id: "stripe",
    label: "Stripe",
    impact: "Every payment: Buy Credits, Pay Bill, Add a place and Premier. A rejected key means nobody can pay",
  },
  {
    id: "foursquare",
    label: "Foursquare",
    impact: "The Foursquare score signal and the Foursquare step of Create and Deep Update. Fails soft: the place builds without it",
  },
  {
    id: "email",
    label: "Email (Resend)",
    impact: "Team invites and the owner's credit-line decision email. Without it those are skipped; nothing else breaks",
  },
  {
    id: "expo-push",
    label: "Expo push",
    impact: "Every push notification to the phone app. Down means guests are told nothing",
  },
];

function pickString(row: Record<string, unknown>, key: string, fallback: string): string {
  const v = row[key];
  return typeof v === "string" && v.trim() ? v : fallback;
}

function pickNumber(row: Record<string, unknown>, key: string): number | null {
  const v = row[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Defensive read of the EF payload — an unknown provider id still renders. */
export function coerceResults(raw: unknown): ProbeResult[] {
  if (!Array.isArray(raw)) return [];
  const out: ProbeResult[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id : null;
    if (!id) continue;
    const known = KNOWN_PROBES.find((p) => p.id === id);
    const verdict = isVerdict(row.verdict) ? row.verdict : "down";
    out.push({
      id,
      label: pickString(row, "label", known?.label ?? id),
      impact: pickString(row, "impact", known?.impact ?? ""),
      verdict,
      envKeys: Array.isArray(row.envKeys)
        ? row.envKeys.filter((k): k is string => typeof k === "string")
        : [],
      httpStatus: pickNumber(row, "httpStatus"),
      latencyMs: pickNumber(row, "latencyMs"),
      detail: pickString(row, "detail", "No detail returned."),
    });
  }
  return out;
}
