// The person Mesita pays (MESITA-7129): one `payees` row per guest and Stripe
// mode, shared by Refunds and Referrals. The guest types their bank account on
// Stripe's own form; Mesita keeps Stripe's ids, whether Stripe can pay them,
// and when the account last changed. Never a CLABE or any other bank detail.
//
// Stripe Global Payouts calls them a recipient: a v2 Account in Mexico, an
// individual, that asks for one capability, `bank_accounts.local` (Mexican
// pesos to a Mexican bank). They need no Stripe account of their own.
//
// `ready` is Stripe's word and nobody else's: the capability is active AND one
// bank account can be paid. It is read again from Stripe when the guest comes
// back from the form, when Stripe sends an event, and before every payout, so
// a late or repeated event changes nothing.
//
// The guest can change their bank account, never remove it. A different bank
// account than the last one stamps bank_changed_at, which payout_open reads.
//
// The doors are behind the `global_payouts` flag: off, they answer 404
// not_available before any read or Stripe call. This is the payees table's one
// writer.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { runInBackground } from "../core/background.ts";
import { errorMessage } from "../core/errors.ts";
import { flagOn } from "../core/flags.ts";
import { json } from "../core/http.ts";
import { isAllowedReturnUrl, paymentsLivemode, payoutsStripeKey, StripeError } from "../integrations/stripe/stripe.ts";
import { type StripeV2Call, stripeV2Client } from "../integrations/stripe/stripe-v2.ts";
import { sendRefundNotices } from "../refunds/refund-notices.ts";

export type PayoutDeps = {
  admin: SupabaseClient;
  /** Stripe with the payouts key, or null when that key is not set. */
  stripe: StripeV2Call | null;
  /** The key's mode. Every row read or written is of this mode. */
  livemode: boolean;
  /** Waits before the one retry of a call Stripe says is still running
   *  (tests pass an instant one). */
  wait?: (ms: number) => Promise<void>;
};

/** What every payouts call runs on, read from the environment. */
export function payoutDeps(admin: SupabaseClient): PayoutDeps {
  const key = payoutsStripeKey();
  return { admin, stripe: key ? stripeV2Client(key) : null, livemode: paymentsLivemode() };
}

export type PayeeRow = {
  id: string;
  consumer_id: string;
  livemode: boolean;
  stripe_recipient_id: string | null;
  stripe_payout_method_id: string | null;
  ready: boolean;
  bank_changed_at: string | null;
};

const PAYEE_COLUMNS = "id, consumer_id, livemode, stripe_recipient_id, stripe_payout_method_id, ready, bank_changed_at";

/** Recipients are in Mexico and are paid pesos, like the referral program. */
const PAYEE_COUNTRY = "mx";
export const PAYEE_CURRENCY = "mxn";

/** A guest's payee row in this mode, or null. Throws on a failed read. */
export async function readPayee(admin: SupabaseClient, consumerId: string, livemode: boolean): Promise<PayeeRow | null> {
  const { data, error } = await admin.from("payees").select(PAYEE_COLUMNS).eq("consumer_id", consumerId).eq("livemode", livemode).maybeSingle();
  if (error) throw new Error(`payees: ${error.message}`);
  return (data as PayeeRow | null) ?? null;
}

/** The payee Stripe calls `recipientId`, or null. Throws on a failed read. */
export async function readPayeeByRecipient(admin: SupabaseClient, recipientId: string): Promise<PayeeRow | null> {
  const { data, error } = await admin.from("payees").select(PAYEE_COLUMNS).eq("stripe_recipient_id", recipientId).maybeSingle();
  if (error) throw new Error(`payees: ${error.message}`);
  return (data as PayeeRow | null) ?? null;
}

/** The guest's payee row, written first when there is none. Two first taps at
 *  once keep one row. "no_profile": the guest has no consumers row yet. */
async function ensurePayee(deps: PayoutDeps, consumerId: string): Promise<PayeeRow | "no_profile"> {
  const found = await readPayee(deps.admin, consumerId, deps.livemode);
  if (found) return found;
  const { error } = await deps.admin
    .from("payees")
    .upsert({ consumer_id: consumerId, livemode: deps.livemode }, { onConflict: "consumer_id,livemode", ignoreDuplicates: true });
  if (error) {
    if ((error as { code?: string }).code === "23503") return "no_profile";
    throw new Error(`payees insert: ${error.message}`);
  }
  const payee = await readPayee(deps.admin, consumerId, deps.livemode);
  if (!payee) throw new Error("payees: the row just written could not be read");
  return payee;
}

// ── What Stripe says ───────────────────────────────────────────────────────

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});

/** Whether Stripe's Account says this person may be paid in their bank. Pure. */
export function canReceive(account: Json): boolean {
  const caps = obj(obj(obj(account.configuration).recipient).capabilities);
  return obj(obj(caps.bank_accounts).local).status === "active";
}

/** The bank account to pay: the person's own choice on Stripe's form (their
 *  default for pesos) when it can be paid, else the newest that can. Null when
 *  none can. Pure. */
export function usableBank(account: Json, methods: Json[]): string | null {
  const usable = methods.filter((m) => {
    const bank = obj(m.bank_account);
    const currencies = bank.supported_currencies;
    return m.type === "bank_account" && m.archived !== true && bank.archived !== true && obj(m.usage_status).payments === "eligible" &&
      (!Array.isArray(currencies) || currencies.includes(PAYEE_CURRENCY));
  });
  const chosen = obj(obj(account.defaults).payout_methods)[PAYEE_CURRENCY];
  if (usable.some((m) => m.id === chosen)) return String(chosen);
  usable.sort((a, b) => Date.parse(String(b.created)) - Date.parse(String(a.created)));
  return usable.length > 0 ? String(usable[0].id) : null;
}

/** Reads the person again from Stripe and stores what it says. `changed` is
 *  true when one bank account has just replaced another: the person is told,
 *  whoever asked (the row is written by a trigger, MESITA-7131). A payee Stripe does not know yet is answered as it is.
 *  Throws on a failed Stripe call or write. */
export async function refreshPayee(deps: PayoutDeps, payee: PayeeRow): Promise<{ payee: PayeeRow; changed: boolean }> {
  const recipient = payee.stripe_recipient_id;
  if (!recipient || !deps.stripe) return { payee, changed: false };
  const account = await deps.stripe("GET", `core/accounts/${recipient}`, { include: ["configuration.recipient", "defaults"] });
  if (account.livemode !== payee.livemode) throw new Error(`payee ${payee.id}: Stripe's account is of the other mode`);
  const list = await deps.stripe("GET", "money_management/payout_methods", { limit: 100 }, { context: recipient });
  const bank = usableBank(account, Array.isArray(list.data) ? (list.data as Json[]) : []);

  const before = payee.stripe_payout_method_id;
  const changed = bank !== null && before !== null && bank !== before;
  const now = new Date().toISOString();
  const { data, error } = await deps.admin
    .from("payees")
    .update({
      ready: bank !== null && canReceive(account),
      // The last bank account stays named while none can be paid, so the next
      // one reads as a change.
      ...(bank !== null ? { stripe_payout_method_id: bank } : {}),
      ...(changed ? { bank_changed_at: now } : {}),
      updated_at: now,
    })
    .eq("id", payee.id)
    .eq("stripe_recipient_id", recipient)
    .select(PAYEE_COLUMNS);
  if (error) throw new Error(`payees update: ${error.message}`);
  const row = Array.isArray(data) ? (data[0] as PayeeRow | undefined) : undefined;
  if (!row) throw new Error(`payee ${payee.id}: the row no longer names ${recipient}`);
  if (changed) runInBackground(sendRefundNotices(deps.admin, { bankOf: row.consumer_id }));
  return { payee: row, changed };
}

// ── The bank form ──────────────────────────────────────────────────────────

/** How long a second tap waits for the first one's Stripe call to finish. */
export const STRIPE_BUSY_WAIT_MS = 1500;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** The body of Stripe's recipient create. The person gives their legal name
 *  and bank account on Stripe's form; Mesita sends only an email. Pure. */
export function recipientParams(payeeId: string, email: string): Json {
  return {
    contact_email: email,
    display_name: `Mesita guest ${payeeId.slice(0, 8)}`,
    identity: { country: PAYEE_COUNTRY, entity_type: "individual" },
    configuration: { recipient: { capabilities: { bank_accounts: { local: { requested: true } } } } },
    metadata: { mesita_payee_id: payeeId },
  };
}

/** Stripe's recipient for this payee, made on the first call and stored before
 *  any link to it exists. The idempotency key is the payee's id, so two first
 *  taps make one recipient. */
async function ensureRecipient(deps: PayoutDeps, stripe: StripeV2Call, payee: PayeeRow, email: string): Promise<PayeeRow> {
  const create = () => stripe("POST", "core/accounts", recipientParams(payee.id, email), { idempotencyKey: `payee:${payee.id}` });
  let account: Json;
  try {
    account = await create();
  } catch (err) {
    if (!(err instanceof StripeError) || err.httpStatus !== 409) throw err;
    await (deps.wait ?? sleep)(STRIPE_BUSY_WAIT_MS);
    account = await create();
  }
  if (account.livemode !== payee.livemode) throw new Error(`payee ${payee.id}: Stripe made the account in the other mode`);
  const { error } = await deps.admin
    .from("payees")
    .update({ stripe_recipient_id: String(account.id), updated_at: new Date().toISOString() })
    .eq("id", payee.id)
    .is("stripe_recipient_id", null);
  if (error) throw new Error(`payees update: ${error.message}`);
  const stored = await readPayee(deps.admin, payee.consumer_id, payee.livemode);
  if (!stored?.stripe_recipient_id) throw new Error(`payee ${payee.id}: the recipient could not be stored`);
  return stored;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function notAvailable(): Response {
  return json({ ok: false, code: "not_available", error: "Not available" }, 404);
}

/** consumer-payout-account-start's whole reply, after its door.
 *  Body: { return_url, email? }. Every call answers a fresh link to Stripe's
 *  form, which opens once and dies in about five minutes: the first time to
 *  add a bank account, after that to change it. Stripe sends the person back
 *  to return_url with ?stripe=return, or ?stripe=refresh when the link was
 *  dead, and the app then asks for a new one as the signed-in guest.
 *
 *  200 { ok: true, url, expires_at }
 *  400 { ok: false, code: "invalid", error }         return_url not Mesita's, or a bad email
 *  404 { ok: false, code: "not_available", error }   global_payouts off
 *  409 { ok: false, code: "no_profile", error }      the guest has no consumers row
 *  409 { ok: false, code: "email_needed", error }    Stripe needs an email and the account has none
 *  502 { ok: false, code: "stripe", error }          Stripe refused or failed
 *  503 { ok: false, code: "stripe_off", error }      no payouts key
 *  500 { ok: false, code: "failed", error }          the row could not be read or written */
export async function startPayoutAccount(deps: PayoutDeps, user: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  if (!(await flagOn(deps.admin, "global_payouts"))) return notAvailable();
  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" }, 400);
  }
  const typed = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (typed && (typed.length > 254 || !EMAIL_RE.test(typed))) return json({ ok: false, code: "invalid", error: "That email doesn't look right" }, 400);
  const stripe = deps.stripe;
  if (!stripe) return json({ ok: false, code: "stripe_off", error: "Stripe isn't set up on this server" }, 503);

  try {
    let payee = await ensurePayee(deps, user.id);
    if (payee === "no_profile") return json({ ok: false, code: "no_profile", error: "Finish setting up your Mesita account first" }, 409);
    if (!payee.stripe_recipient_id) {
      const email = user.emailLower ?? typed;
      if (!email) return json({ ok: false, code: "email_needed", error: "Add an email to get paid" }, 409);
      payee = await ensureRecipient(deps, stripe, payee, email);
    }

    const back = new URL(returnUrl);
    back.searchParams.set("stripe", "return");
    const refresh = new URL(returnUrl);
    refresh.searchParams.set("stripe", "refresh");
    const use = payee.stripe_payout_method_id ? "account_update" : "account_onboarding";
    const link = await stripe("POST", "core/account_links", {
      account: payee.stripe_recipient_id,
      use_case: { type: use, [use]: { return_url: back.toString(), refresh_url: refresh.toString() } },
    });
    return json({ ok: true, url: String(link.url), expires_at: link.expires_at ?? null });
  } catch (err) {
    // Stripe's words go to the log; the guest reads one sentence.
    console.error(`[consumer-payout-account-start] ${user.id}: ${errorMessage(err)}`);
    if (err instanceof StripeError) {
      return json({ ok: false, code: "stripe", error: "Stripe couldn't open the form right now. Try again in a minute." }, 502);
    }
    return json({ ok: false, code: "failed", error: "The form could not be opened" }, 500);
  }
}

/** consumer-payout-account-get's whole reply, after its door: the caller's own
 *  row only. Body: { returned?: true } when the guest has just come back from
 *  Stripe's form. The person is read again from Stripe then, and while they
 *  are not ready; a failed Stripe read answers the stored state.
 *
 *  200 { ok: true, state: "needs_bank" | "ready", bank_added, bank_changed_at }
 *      bank_added: a bank account was added before, so the button reads
 *      "Change account"; with needs_bank, Stripe cannot pay it (yet)
 *  404 { ok: false, code: "not_available", error }   global_payouts off
 *  500 { ok: false, code: "failed", error }          the row could not be read */
export async function answerPayoutAccountGet(deps: PayoutDeps, user: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  if (!(await flagOn(deps.admin, "global_payouts"))) return notAvailable();
  let payee: PayeeRow | null;
  try {
    payee = await readPayee(deps.admin, user.id, deps.livemode);
  } catch (err) {
    console.error(`[consumer-payout-account-get] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, code: "failed", error: "Your bank account could not be read" }, 500);
  }
  if (payee && (body.returned === true || !payee.ready)) {
    try {
      payee = (await refreshPayee(deps, payee)).payee;
    } catch (err) {
      console.error(`[consumer-payout-account-get] ${user.id}: refresh ${errorMessage(err)}`);
    }
  }
  return json({
    ok: true,
    state: payee?.ready ? "ready" : "needs_bank",
    bank_added: !!payee?.stripe_payout_method_id,
    bank_changed_at: payee?.bank_changed_at ?? null,
  });
}
