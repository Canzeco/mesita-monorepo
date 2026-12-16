import { useQuery } from "@tanstack/react-query";
import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

// ME › REFERRALS (Genesis I4, MESITA-5790; the whole program in the app since
// MESITA-6280, native since MESITA-6289): the guest's standing and their
// money by state (consumer-partner-get), their code
// (consumer-partner-code-create), the bank account Mesita pays them in
// (consumer-payout-account-start and -get, MESITA-7132) and the two lists
// (consumer-partner-purchases-list, consumer-partner-payouts-list). The rules
// and every sum are the server's; every partner call answers 404
// `not_available` while `genesis_partners` is off.

const codeSchema = z.object({
  code: z.string(),
  status: z.enum(["active", "expired", "deactivated"]).catch("expired"),
  expires_at: z.string().catch(""),
  ended_at: z.string().nullish().catch(null),
});

/** The live code with its expiry, or else the newest one with why it ended. */
export type PartnerCode = z.infer<typeof codeSchema>;

const cents = z.number().catch(0);

/** One currency of the guest's commissions, by where they stand, in minor
 *  units. The server's sums: nothing here is added up on the phone. */
const totalsSchema = z.object({
  currency: z.string(),
  clearing_cents: cents,
  on_hold_cents: cents,
  needs_bank_cents: cents,
  ready_cents: cents,
  problem_cents: cents,
  on_its_way_cents: cents,
  paid_cents: cents,
  owed_back_cents: cents,
});
export type PartnerTotals = z.infer<typeof totalsSchema>;

/** What a code earns on one purchase at today's prices: what the place pays
 *  with the code, and the guest's half. The server's count. */
const earnSchema = z.object({
  bought: z.enum(["place_create", "pro"]),
  pays_cents: z.number(),
  earns_cents: z.number(),
  currency: z.string(),
});
export type PartnerEarn = z.infer<typeof earnSchema>;

const standingSchema = z.object({
  partner: z.boolean().catch(false),
  deactivated: z.boolean().catch(false),
  partner_code: codeSchema.nullish().catch(null),
  payouts_open: z.boolean().catch(false),
  bank_added: z.boolean().catch(false),
  bank_ready: z.boolean().catch(false),
  totals: z.array(totalsSchema).catch([]),
  earns: z.array(earnSchema).catch([]),
});

export type PartnerStanding = {
  partner: boolean;
  /** The guest was a partner and left (or was removed from) the program. */
  deactivated: boolean;
  code: PartnerCode | null;
  /** Bank payouts are open: the guest can add a bank account and be paid.
   *  Closed, what they earn is kept for them. */
  payoutsOpen: boolean;
  /** The guest added a bank account. */
  bankAdded: boolean;
  /** Stripe can pay that bank account. */
  bankReady: boolean;
  totals: PartnerTotals[];
  earns: PartnerEarn[];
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
        code: answer.partner_code ?? null,
        payoutsOpen: answer.payouts_open,
        bankAdded: answer.bank_added,
        bankReady: answer.bank_ready,
        totals: answer.totals,
        earns: answer.earns,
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

/** What an Add bank account tap came to: Stripe's form, a question, or why not. */
export type BankFormEnd =
  | { kind: "url"; url: string }
  /** Bank payouts were switched off mid-session. */
  | { kind: "closed" }
  /** Stripe needs an email and the account has none: ask for one. */
  | { kind: "email" }
  | { kind: "refused"; key: string };

/** The refusal an Add bank account answer maps to. Pure. */
export function bankRefusalKey(code: string | null): string {
  switch (code) {
    case "no_profile":
      return "mePartners.noProfile";
    case "invalid":
      return "mePartners.bankEmailBad";
    case "stripe_off":
      return "mePartners.stripeOff";
    case "stripe":
      return "mePartners.stripeFailed";
    default:
      return "mePartners.connectFailed";
  }
}

/** A fresh link to Stripe's form, where the guest types or changes their
 *  bank account; it returns to `returnUrl`, an https address on mesita.ai or
 *  a subdomain (@/lib/web-return). `email` only when the server asked. */
export function startBankForm(returnUrl: string, email?: string): Promise<BankFormEnd> {
  return callEdge(
    "consumer-payout-account-start",
    { return_url: returnUrl, ...(email ? { email } : {}) },
    z.object({ url: z.string() }),
    { mutation: true },
  ).then(
    (answer): BankFormEnd => ({ kind: "url", url: answer.url }),
    (err: unknown): BankFormEnd => {
      const code = refusalCode(err);
      if (code === "not_available") return { kind: "closed" };
      if (code === "email_needed") return { kind: "email" };
      return { kind: "refused", key: bankRefusalKey(code) };
    },
  );
}

/** Back from Stripe's form: the server reads the bank account from Stripe
 *  again, so the next standing read is true. A failure is silent: the pull
 *  reads it again. */
export function bankFormReturned(): Promise<void> {
  return callEdge("consumer-payout-account-get", { returned: true }, z.object({}).passthrough()).then(
    () => undefined,
    () => undefined,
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

/** Where a commission stands, in the server's words. */
const commissionState = z.enum(["clearing", "needs_bank", "ready", "on_its_way", "paid", "on_hold", "problem", "void"]).catch("clearing");
export type PartnerCommissionState = z.infer<typeof commissionState>;

export const purchaseSchema = z.object({
  id: z.string(),
  created_at: z.string().catch(""),
  /** The code the place used. */
  code: z.string().catch(""),
  bought: z.enum(["place_create", "pro", "max", "upgrade", "renewal"]).catch("place_create"),
  plan: z.enum(["pro", "max"]).nullish().catch(null),
  place_name: z.string().nullish().catch(null),
  amount_paid_cents: z.number(),
  /** What the guest keeps of it: already less what a refund took back. */
  commission_cents: z.number(),
  /** What a refund or a lost dispute took back; 0 when nothing. */
  taken_back_cents: z.number().catch(0),
  /** When the payout that holds it reached the bank. */
  paid_at: z.string().nullish().catch(null),
  currency: z.string(),
  state: commissionState,
});
export type PartnerPurchase = z.infer<typeof purchaseSchema>;

const payoutSchema = z.object({
  id: z.string(),
  created_at: z.string().catch(""),
  paid_at: z.string().nullish().catch(null),
  amount_cents: z.number(),
  currency: z.string(),
  state: z.enum(["on_its_way", "paid", "needs_bank", "problem"]).catch("on_its_way"),
});
export type PartnerPayout = z.infer<typeof payoutSchema>;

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

export type PartnerPayouts = { testMode: boolean; payouts: PartnerPayout[] };

/** What Mesita sent to the guest's bank account, newest first. */
export function listPartnerPayouts(signal?: AbortSignal): Promise<PartnerList<PartnerPayouts>> {
  return asList(
    callEdge(
      "consumer-partner-payouts-list",
      {},
      z.object({ test_mode: z.boolean().catch(false), payouts: z.array(payoutSchema).catch([]) }),
      { signal },
    ).then((answer) => ({ testMode: answer.test_mode, payouts: answer.payouts })),
  );
}

/** One line of the money summary: a catalog key and its amount. */
export type MoneyLine = { key: string; cents: number; currency: string };

/** A currency's summary lines, in reading order, the empty ones left out.
 *  While bank payouts are closed, what could be paid reads as kept. Pure:
 *  the amounts are the server's; the two that read as one line while payouts
 *  are closed are shown together. */
export function moneyLines(t: PartnerTotals, payoutsOpen: boolean): MoneyLine[] {
  const lines: [string, number][] = payoutsOpen
    ? [
        ["mePartners.stateClearing", t.clearing_cents],
        ["mePartners.stateOnHold", t.on_hold_cents],
        ["mePartners.stateNeedsBank", t.needs_bank_cents],
        ["mePartners.stateReady", t.ready_cents],
        ["mePartners.stateProblem", t.problem_cents],
        ["mePartners.stateOnItsWay", t.on_its_way_cents],
        ["mePartners.statePaid", t.paid_cents],
        ["mePartners.sumOwedBack", t.owed_back_cents],
      ]
    : [
        ["mePartners.stateClearing", t.clearing_cents],
        ["mePartners.stateOnHold", t.on_hold_cents],
        ["mePartners.stateKept", t.needs_bank_cents + t.ready_cents],
        ["mePartners.stateProblem", t.problem_cents],
        ["mePartners.stateOnItsWay", t.on_its_way_cents],
        ["mePartners.statePaid", t.paid_cents],
        ["mePartners.sumOwedBack", t.owed_back_cents],
      ];
  return lines.filter(([, cents]) => cents > 0).map(([key, cents]) => ({ key, cents, currency: t.currency.toUpperCase() }));
}

/** The catalog key of a commission's state. While bank payouts are closed, a
 *  commission that could be paid reads as kept. Pure. */
export function stateKey(state: PartnerCommissionState, payoutsOpen: boolean): string {
  switch (state) {
    case "clearing":
      return "mePartners.stateClearing";
    case "on_hold":
      return "mePartners.stateOnHold";
    case "needs_bank":
      return payoutsOpen ? "mePartners.stateNeedsBank" : "mePartners.stateKept";
    case "ready":
      return payoutsOpen ? "mePartners.stateReady" : "mePartners.stateKept";
    case "problem":
      return "mePartners.stateProblem";
    case "on_its_way":
      return "mePartners.stateOnItsWay";
    case "paid":
      return "mePartners.statePaid";
    case "void":
      return "mePartners.statusVoid";
  }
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
