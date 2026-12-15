import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

// ME › PARTNERS (Genesis I4, MESITA-5790; the whole program in the app since
// MESITA-6280, native since MESITA-6289): the guest's standing
// (consumer-partner-get), Generate (consumer-partner-code-create), Stripe's
// hosted setup (consumer-partner-onboarding-start) and the two lists
// (consumer-partner-purchases-list, consumer-partner-payouts-list). The rules
// are the server's; every call answers 404 `not_available` while
// `genesis_partners` is off.

export type PartnerStripeStatus = "none" | "onboarding" | "ready";

const codeSchema = z.object({
  code: z.string(),
  status: z.enum(["active", "expired", "deactivated"]).catch("expired"),
  expires_at: z.string().catch(""),
  ended_at: z.string().nullish().catch(null),
});

/** The live code with its expiry, or else the newest one with why it ended. */
export type PartnerCode = z.infer<typeof codeSchema>;

const standingSchema = z.object({
  partner: z.boolean().catch(false),
  deactivated: z.boolean().catch(false),
  stripe_status: z.enum(["none", "onboarding", "ready"]).catch("none"),
  partner_code: codeSchema.nullish().catch(null),
});

export type PartnerStanding = {
  partner: boolean;
  /** The guest was a partner and left (or was removed from) the program. */
  deactivated: boolean;
  stripeStatus: PartnerStripeStatus;
  code: PartnerCode | null;
};

/** The read, with "off" as an answer rather than a failure. */
export type PartnerAnswer = { on: false } | { on: true; standing: PartnerStanding };

export function readPartnerStanding(signal?: AbortSignal): Promise<PartnerAnswer> {
  return callEdge("consumer-partner-get", {}, standingSchema, { signal }).then(
    (answer): PartnerAnswer => ({
      on: true,
      standing: {
        partner: answer.partner,
        deactivated: answer.deactivated,
        stripeStatus: answer.stripe_status,
        code: answer.partner_code ?? null,
      },
    }),
    (err: unknown): PartnerAnswer => {
      if (isPartnersOff(err)) return { on: false };
      throw err;
    },
  );
}

/** The program is off on the server (`genesis_partners`). Pure. */
export function isPartnersOff(err: unknown): boolean {
  return err instanceof EdgeError && err.status === 404 && err.code === "not_available";
}

/** The guest has no partners row yet: the lists answer 403 `not_partner`. */
export function isNotPartner(err: unknown): boolean {
  return err instanceof EdgeError && err.status === 403 && err.code === "not_partner";
}

const refusalCode = (err: unknown): string | null => (err instanceof EdgeError ? err.code : null);

/** What a Generate tap came to. */
export type GenerateEnd =
  | { kind: "made"; code: PartnerCode }
  /** The guest left the program. */
  | { kind: "left" }
  /** The program was switched off mid-session. */
  | { kind: "off" }
  /** A refusal, as a catalog key. */
  | { kind: "refused"; key: string };

/** The refusal a Generate answer maps to, in the app's own keys. Pure. */
export function generateRefusalKey(code: string | null): string {
  switch (code) {
    case "busy":
      return "mePartners.busy";
    case "try_again":
      return "mePartners.tryAgainSoon";
    case "no_profile":
      return "mePartners.noProfile";
    case "code_taken":
      return "mePartners.codeTaken";
    case "bad_code":
      return "mePartners.codeBad";
    default:
      return "mePartners.generateFailed";
  }
}

/** What a guest may type as their code (MESITA-6740, Pato 2026-12-11):
 *  letters only, 3 to 6, shown and stored in capitals. The server checks the
 *  same rule (_shared/partners/code.ts chosenPartnerCode). */
export const CODE_MIN = 3;
export const CODE_MAX = 6;

/** The field's text as the code it would be: anything but ASCII letters
 *  dropped, capitals, at most CODE_MAX. Pure. */
export function typedCode(raw: string): string {
  return raw.replace(/[^A-Za-z]/g, "").toUpperCase().slice(0, CODE_MAX);
}

/** Whether a typed code has the shape to be checked. Pure. */
export function codeShapeOk(code: string): boolean {
  return new RegExp(`^[A-Z]{${CODE_MIN},${CODE_MAX}}$`).test(code);
}

/** Whether a code is free, as the guest types it: the server's own check,
 *  writing nothing. */
export type CodeFree = "free" | "taken" | "off" | "failed";

export function checkCodeFree(code: string, signal?: AbortSignal): Promise<CodeFree> {
  return callEdge("consumer-partner-code-create", { code, check: true }, z.object({ available: z.boolean() }), { signal }).then(
    (answer): CodeFree => (answer.available ? "free" : "taken"),
    (err: unknown): CodeFree => (refusalCode(err) === "not_available" ? "off" : "failed"),
  );
}

/** Makes the guest's chosen code, making them a partner on the way. A live
 *  code made elsewhere (409 `has_active_code`) is shown as made. */
export function createPartnerCode(code: string): Promise<GenerateEnd> {
  return callEdge("consumer-partner-code-create", { code }, z.object({ partner_code: codeSchema }), { mutation: true }).then(
    (answer): GenerateEnd => ({ kind: "made", code: answer.partner_code }),
    (err: unknown): GenerateEnd => {
      const code = refusalCode(err);
      if (code === "has_active_code" && err instanceof EdgeError) {
        const held = codeSchema.safeParse(err.body.partner_code);
        if (held.success) return { kind: "made", code: held.data };
      }
      if (code === "partner_deactivated") return { kind: "left" };
      if (code === "not_available") return { kind: "off" };
      return { kind: "refused", key: generateRefusalKey(code) };
    },
  );
}

/** What a Connect Stripe tap came to: Stripe's hosted page, or why not. */
export type OnboardingEnd = { kind: "url"; url: string } | { kind: "off" } | { kind: "refused"; key: string };

/** The refusal a Connect Stripe answer maps to. Pure. */
export function connectRefusalKey(code: string | null): string {
  switch (code) {
    case "partner_deactivated":
      return "mePartners.deactivated";
    case "no_profile":
      return "mePartners.noProfile";
    case "stripe_off":
      return "mePartners.stripeOff";
    case "stripe":
      return "mePartners.stripeFailed";
    default:
      return "mePartners.connectFailed";
  }
}

/** A fresh Stripe-hosted onboarding link that returns to `returnUrl`, an
 *  https address on mesita.ai or a subdomain (@/lib/web-return). */
export function startPartnerOnboarding(returnUrl: string): Promise<OnboardingEnd> {
  return callEdge("consumer-partner-onboarding-start", { return_url: returnUrl }, z.object({ url: z.string() }), { mutation: true }).then(
    (answer): OnboardingEnd => ({ kind: "url", url: answer.url }),
    (err: unknown): OnboardingEnd => {
      const code = refusalCode(err);
      return code === "not_available" ? { kind: "off" } : { kind: "refused", key: connectRefusalKey(code) };
    },
  );
}

/** The symbols Mesita draws a code from: no vowels, none of 0 O 1 I L. */
const DRAWN_CODE_RE = /^[BCDFGHJKMNPQRSTVWXYZ2-9]{8}$/;

/** A code as the page shows it: a drawn one grouped XXXX-XXXX for reading
 *  aloud, any other exactly as stored. Copy and Share send the code itself. */
export function displayPartnerCode(code: string): string {
  return DRAWN_CODE_RE.test(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** The code's Referrals link (MESITA-6283): the phone app opens it on Add a
 *  place with the code typed (@/features/auth links.ts); the web shows the
 *  code with Copy code (apps/web-landing app/(guest)/r/[code]). */
export function referralLink(code: string): string {
  return `https://mesita.ai/r/${encodeURIComponent(code)}`;
}

// ── The purchases and the payouts ───────────────────────────────────────────
// Every amount is integer minor units with its currency, the server's.

const commissionStatus = z.enum(["pending", "transferred", "reversed", "owed_back", "void"]).catch("void");
export type PartnerCommissionStatus = z.infer<typeof commissionStatus>;

export const purchaseSchema = z.object({
  id: z.string(),
  created_at: z.string().catch(""),
  bought: z.enum(["place_create", "pro", "max", "upgrade", "renewal"]).catch("place_create"),
  plan: z.enum(["pro", "max"]).nullish().catch(null),
  place_name: z.string().nullish().catch(null),
  amount_paid_cents: z.number(),
  commission_cents: z.number(),
  /** Taken back by refunds, and kept by Mesita against money owed back; the
   *  server's `commission_cents` is already net of both. 0 when not sent. */
  taken_back_cents: z.number().catch(0),
  netted_cents: z.number().catch(0),
  currency: z.string(),
  status: commissionStatus,
});
export type PartnerPurchase = z.infer<typeof purchaseSchema>;

const transferSchema = z.object({
  id: z.string(),
  created_at: z.string().catch(""),
  transferred_at: z.string().nullish().catch(null),
  amount_cents: z.number(),
  currency: z.string(),
  status: commissionStatus,
});
export type PartnerTransfer = z.infer<typeof transferSchema>;

/** One list read: the program off, not a partner yet (the list hides), or
 *  its data. A failure throws. */
export type PartnerList<T> = { kind: "off" } | { kind: "not_partner" } | { kind: "ready"; data: T };

function asList<T>(read: Promise<T>): Promise<PartnerList<T>> {
  return read.then(
    (data): PartnerList<T> => ({ kind: "ready", data }),
    (err: unknown): PartnerList<T> => {
      if (isPartnersOff(err)) return { kind: "off" };
      if (isNotPartner(err)) return { kind: "not_partner" };
      throw err;
    },
  );
}

export type PartnerPurchases = { testMode: boolean; purchases: PartnerPurchase[] };

/** Every purchase that used the partner's codes, newest first. */
export function listPartnerPurchases(signal?: AbortSignal): Promise<PartnerList<PartnerPurchases>> {
  return asList(
    callEdge(
      "consumer-partner-purchases-list",
      {},
      z.object({ test_mode: z.boolean().catch(false), purchases: z.array(purchaseSchema).catch([]) }),
      { signal },
    ).then((answer) => ({ testMode: answer.test_mode, purchases: answer.purchases })),
  );
}

export type PartnerPayouts = { testMode: boolean; transfers: PartnerTransfer[]; dashboard: boolean };

/** The transfers, newest first, and whether Stripe's Express dashboard can
 *  be opened. */
export function listPartnerPayouts(signal?: AbortSignal): Promise<PartnerList<PartnerPayouts>> {
  return asList(
    callEdge(
      "consumer-partner-payouts-list",
      {},
      z.object({
        test_mode: z.boolean().catch(false),
        transfers: z.array(transferSchema).catch([]),
        dashboard: z.boolean().catch(false),
      }),
      { signal },
    ).then((answer) => ({ testMode: answer.test_mode, transfers: answer.transfers, dashboard: answer.dashboard })),
  );
}

/** The button's tap: a fresh one-time login link into the Express dashboard
 *  (Stripe's links are single use), or null when there is none to open. */
export function partnerDashboardLink(): Promise<string | null> {
  return callEdge(
    "consumer-partner-payouts-list",
    { dashboard_link: true },
    z.object({ dashboard_url: z.string().nullish().catch(null) }),
  ).then(
    (answer) => answer.dashboard_url ?? null,
    () => null,
  );
}

/** A commission the partner keeps: on its way or paid. A reversed one and
 *  one never due count for nothing. */
export function commissionCounts(status: PartnerCommissionStatus): boolean {
  return status === "pending" || status === "transferred";
}

type Sum = { currency: string; cents: number };
type Counted = Pick<PartnerPurchase, "commission_cents" | "currency" | "status">;

/** The commissions the partner keeps, summed per currency (never across
 *  currencies), in the order each currency first appears. Pure. */
export function commissionTotals(purchases: Counted[]): Sum[] {
  const totals = new Map<string, number>();
  for (const p of purchases) {
    const currency = p.currency.toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + (commissionCounts(p.status) ? p.commission_cents : 0));
  }
  return [...totals].map(([currency, cents]) => ({ currency, cents }));
}

/** The commissions still pending, one sum per currency. Pure. */
export function waitingTotals(purchases: Counted[]): Sum[] {
  const totals = new Map<string, number>();
  for (const p of purchases) {
    if (p.status !== "pending") continue;
    const currency = p.currency.toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + p.commission_cents);
  }
  return [...totals].filter(([, cents]) => cents > 0).map(([currency, cents]) => ({ currency, cents }));
}

/** One currency of the Payouts summary, in minor units. `sent` is null while
 *  the payouts list is not read. */
export type SummaryRow = {
  currency: string;
  /** What the guest keeps: pending and sent commissions, net of refunds. */
  earned: number;
  /** Not yet moved to Stripe. */
  pending: number;
  /** What was moved to Stripe: every payouts row, whatever became of it. */
  sent: number | null;
  /** Taken back by refunds. */
  takenBack: number;
  /** Kept by Mesita against money owed back. */
  netted: number;
};

type Summed = Pick<PartnerPurchase, "commission_cents" | "taken_back_cents" | "netted_cents" | "currency" | "status">;

/** The Payouts summary: one row per currency present in either list (never
 *  summed across currencies), in the order each first appears. Pure. */
export function summaryRows(purchases: Summed[], transfers: Pick<PartnerTransfer, "amount_cents" | "currency">[] | null): SummaryRow[] {
  const rows = new Map<string, SummaryRow>();
  const row = (currency: string): SummaryRow => {
    const key = currency.toUpperCase();
    let found = rows.get(key);
    if (!found) {
      found = { currency: key, earned: 0, pending: 0, sent: transfers ? 0 : null, takenBack: 0, netted: 0 };
      rows.set(key, found);
    }
    return found;
  };
  for (const p of purchases) {
    const r = row(p.currency);
    if (commissionCounts(p.status)) r.earned += p.commission_cents;
    if (p.status === "pending") r.pending += p.commission_cents;
    r.takenBack += p.taken_back_cents;
    r.netted += p.netted_cents;
  }
  for (const tr of transfers ?? []) {
    const r = row(tr.currency);
    r.sent = (r.sent ?? 0) + tr.amount_cents;
  }
  return [...rows.values()];
}

/** Kept this long: the switch and a new code change rarely. */
const STALE_MS = 10 * 60 * 1000;

export const PARTNER_STANDING_KEY = ["partner-standing"] as const;
export const PARTNER_PURCHASES_KEY = ["partner-purchases"] as const;
export const PARTNER_PAYOUTS_KEY = ["partner-payouts"] as const;

export function usePartnerStanding(enabled: boolean) {
  return useQuery({
    queryKey: PARTNER_STANDING_KEY,
    queryFn: ({ signal }) => readPartnerStanding(signal),
    enabled,
    staleTime: STALE_MS,
  });
}
