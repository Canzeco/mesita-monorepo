// A partner's Stripe account (MESITA-5722; Genesis I3, I4, point 20): a guest
// becomes a partner by connecting Stripe, and can always read whether their
// payouts are ready.
//
// The account. A partner only receives transfers: a place pays Mesita in
// full on Mesita's own Stripe account, and the partner's commission is one
// transfer from Mesita (separate charges and transfers). So the partner's
// connected account asks for one capability, `transfers`, never
// `card_payments`, and is lighter to open than a place's:
//
//   country             MX (Stripe moves transfers only inside the
//                       platform's region; the program targets Mexico)
//   business_type       individual (a person, usually an influencer)
//   capabilities        transfers only
//   service agreement   full (Stripe's only agreement for MX accounts; the
//                       lighter `recipient` agreement is not offered there)
//   controller          Express dashboard, Stripe collects the requirements,
//                       Mesita pays Stripe's fees and bears the account's
//                       losses (the posture Stripe recommends for separate
//                       charges and transfers)
//
// What Stripe asks the partner (Stripe's requirements for an MX individual
// with transfers only, read 2026-12-05): legal first and last name as in the
// RFC, a website or social profile URL, acceptance of the terms, and a bank
// account (CLABE) for payouts before anything moves; date of birth, home
// address and RFC (individual.id_number) by MX$10,000 transferred. Stripe's
// hosted onboarding asks for all of it; Mesita stores none of it.
//
// The status a partner reads (partnerStripeStatus in admin.ts, the same
// words Admin shows): none = no account yet (or one from the other Stripe
// mode, which onboarding replaces); onboarding = an account Stripe cannot pay
// out to yet; ready = Stripe says the account's transfers capability is
// active and it can pay out (partners.payouts_ready).
//
// Everything here is behind the genesis_partners flag: off, both functions
// answer 404 not_available before any read of partners or any Stripe call.
// The Connect webhook's account.updated for a partner account
// (applyPartnerAccountUpdate) is not behind it: it only records Stripe's
// state on a row that onboarding made.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { flagOn } from "../core/flags.ts";
import { errorMessage } from "../core/errors.ts";
import { isAllowedReturnUrl, type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";
import { partnerStripeStatus, type PartnerStripeStatus } from "./admin.ts";

/** The partner's account country: the program runs in Mexico, and Stripe
 *  moves a transfer only to an account in the platform's region. */
export const PARTNER_ACCOUNT_COUNTRY = "MX";

/** The one capability a partner's account asks for. Frozen by connect.test.ts. */
export const PARTNER_CAPABILITIES = { transfers: { requested: true } } as const;

/** The account's controller: Express dashboard (the partner sees payouts in
 *  Stripe's own app), Stripe collects what it needs, Mesita pays Stripe's
 *  fees and bears the losses. Frozen by connect.test.ts. */
export const PARTNER_CONTROLLER = {
  stripe_dashboard: { type: "express" },
  fees: { payer: "application" },
  losses: { payments: "application" },
  requirement_collection: "stripe",
} as const;

/** The body of Stripe's POST /v1/accounts for a partner. Pure. */
export function partnerAccountParams(args: { partnerId: string; consumerId: string; email: string | null }) {
  return {
    country: PARTNER_ACCOUNT_COUNTRY,
    business_type: "individual",
    capabilities: PARTNER_CAPABILITIES,
    controller: PARTNER_CONTROLLER,
    tos_acceptance: { service_agreement: "full" },
    ...(args.email ? { email: args.email } : {}),
    metadata: { mesita_partner_id: args.partnerId, consumer_id: args.consumerId },
  };
}

/** The idempotency key of a partner's account create: one account per
 *  partner and Stripe mode, so two first taps at once open one account. */
export function partnerAccountKey(partnerId: string, livemode: boolean): string {
  return `partner-connect:${partnerId}:${livemode ? "live" : "test"}`;
}

/** Whether Stripe's Account object says the partner can be paid: the
 *  transfers capability is active and payouts are enabled. Pure. */
export function payoutsReadyFrom(account: Record<string, unknown>): boolean {
  const caps = (account.capabilities ?? {}) as Record<string, unknown>;
  return caps.transfers === "active" && account.payouts_enabled === true;
}

export type PartnerRow = {
  id: string;
  consumer_id: string | null;
  stripe_account_id: string | null;
  stripe_livemode: boolean;
  payouts_ready: boolean;
  deactivated_at: string | null;
};

const PARTNER_COLUMNS = "id, consumer_id, stripe_account_id, stripe_livemode, payouts_ready, deactivated_at";

/** The guest's partner row, or null. Throws on a failed read. */
export async function readPartner(admin: SupabaseClient, consumerId: string): Promise<PartnerRow | null> {
  const { data, error } = await admin.from("partners").select(PARTNER_COLUMNS).eq("consumer_id", consumerId).maybeSingle();
  if (error) throw new Error(`partners: ${error.message}`);
  return (data as PartnerRow | null) ?? null;
}

/** The partner whose connected account this is, or null. Throws on a failed read. */
export async function partnerByAccount(admin: SupabaseClient, accountId: string): Promise<PartnerRow | null> {
  const { data, error } = await admin.from("partners").select(PARTNER_COLUMNS).eq("stripe_account_id", accountId).maybeSingle();
  if (error) throw new Error(`partners: ${error.message}`);
  return (data as PartnerRow | null) ?? null;
}

/** The status the partner reads. An account from the other Stripe mode is
 *  unreachable with this key, so it reads none. Pure. */
export function partnerStatus(row: PartnerRow | null, livemode: boolean): PartnerStripeStatus {
  if (!row || row.stripe_livemode !== livemode) return "none";
  return partnerStripeStatus(row);
}

export type PartnerDeps = {
  admin: SupabaseClient;
  /** Mesita's payments key as a client, or null when it is not set. */
  stripe: StripeCall | null;
  /** The key's universe. */
  livemode: boolean;
};

function notAvailable(): Response {
  return json({ ok: false, code: "not_available", error: "Partners isn't available yet" }, 404);
}

/** consumer-partner-onboarding-start's whole reply, after its door.
 *  Body: { return_url: string }. The first call makes the partners row and
 *  the connected account; every call answers a fresh Stripe-hosted
 *  onboarding link for the same account.
 *
 *  200 { ok: true, url, stripe_status }
 *  400 { ok: false, code: "invalid", error }         return_url not Mesita's
 *  404 { ok: false, code: "not_available", error }   genesis_partners off
 *  409 { ok: false, code: "partner_deactivated", error }
 *  502 { ok: false, code: "stripe", error }          Stripe refused or failed
 *  503 { ok: false, code: "stripe_off", error }      no payments key */
export async function startPartnerOnboarding(deps: PartnerDeps, user: AuthedUser, body: Record<string, unknown>): Promise<Response> {
  const { admin, livemode } = deps;
  if (!(await flagOn(admin, "genesis_partners"))) return notAvailable();

  const returnUrl = body.return_url;
  if (typeof returnUrl !== "string" || !isAllowedReturnUrl(returnUrl)) {
    return json({ ok: false, code: "invalid", error: "return_url is not a Mesita address" }, 400);
  }
  const stripe = deps.stripe;
  if (!stripe) return json({ ok: false, code: "stripe_off", error: "Stripe isn't set up on this server" }, 503);

  try {
    let partner = await readPartner(admin, user.id);
    if (!partner) {
      // Two first taps at once: the unique consumer_id keeps one row, and
      // both read it back.
      const { error } = await admin.from("partners").upsert({ consumer_id: user.id }, { onConflict: "consumer_id", ignoreDuplicates: true });
      if (error) throw new Error(`partners insert: ${error.message}`);
      partner = await readPartner(admin, user.id);
      if (!partner) throw new Error("partners: the row just written could not be read");
    }
    if (partner.deactivated_at) {
      return json({ ok: false, code: "partner_deactivated", error: "This account is no longer in the Partners program" }, 409);
    }

    let accountId = partner.stripe_account_id;
    let ready = partner.payouts_ready;
    // None yet, or one from the other Stripe mode (unreachable with this
    // key): open one. The idempotency key gives two taps at once one account.
    if (!accountId || partner.stripe_livemode !== livemode) {
      const created = await stripe("POST", "accounts", partnerAccountParams({ partnerId: partner.id, consumerId: user.id, email: user.emailLower }), {
        idempotencyKey: partnerAccountKey(partner.id, livemode),
      });
      const newId = String(created.id);
      ready = payoutsReadyFrom(created);
      let write = admin
        .from("partners")
        .update({ stripe_account_id: newId, stripe_livemode: livemode, payouts_ready: ready })
        .eq("id", partner.id);
      // Only over what was read: a concurrent tap that stored first wins.
      write = accountId ? write.eq("stripe_account_id", accountId) : write.is("stripe_account_id", null);
      const { data: written, error } = await write.select("id");
      if (error) throw new Error(`partners update: ${error.message}`);
      if (Array.isArray(written) && written.length === 0) {
        const again = await readPartner(admin, user.id);
        if (!again?.stripe_account_id) throw new Error("partners: the account could not be stored");
        if (again.stripe_account_id !== newId) {
          console.warn(`[consumer-partner-onboarding-start] partner ${partner.id}: ${newId} lost to ${again.stripe_account_id}`);
        }
        accountId = again.stripe_account_id;
        ready = again.payouts_ready;
      } else {
        accountId = newId;
      }
    }

    const back = new URL(returnUrl);
    back.searchParams.set("stripe", "return");
    const refresh = new URL(returnUrl);
    refresh.searchParams.set("stripe", "refresh");
    const link = await stripe("POST", "account_links", {
      account: accountId,
      type: "account_onboarding",
      return_url: back.toString(),
      refresh_url: refresh.toString(),
    });
    return json({ ok: true, url: String(link.url), stripe_status: ready ? "ready" : "onboarding" });
  } catch (err) {
    // Stripe's words go to the log; the guest reads one sentence.
    console.error(`[consumer-partner-onboarding-start] ${user.id}: ${errorMessage(err)}`);
    if (err instanceof StripeError) {
      return json({ ok: false, code: "stripe", error: "Stripe couldn't open the setup right now. Try again in a minute." }, 502);
    }
    return json({ ok: false, error: "The setup could not be started" }, 500);
  }
}

/** consumer-partner-get's whole reply, after its door: the caller's own
 *  partner row only, never anyone else's. An account still onboarding is
 *  re-read from Stripe, so a partner back from Stripe's pages sees the
 *  answer at once; a failed Stripe read answers the stored state.
 *
 *  200 { ok: true, partner: boolean, stripe_status: "none" | "onboarding" | "ready" }
 *  404 { ok: false, code: "not_available", error }   genesis_partners off
 *  500 { ok: false, error }                          the row could not be read */
export async function answerPartnerGet(deps: PartnerDeps, user: AuthedUser): Promise<Response> {
  const { admin, livemode } = deps;
  if (!(await flagOn(admin, "genesis_partners"))) return notAvailable();

  let partner: PartnerRow | null;
  try {
    partner = await readPartner(admin, user.id);
  } catch (err) {
    console.error(`[consumer-partner-get] ${user.id}: ${errorMessage(err)}`);
    return json({ ok: false, error: "Partners could not be read" }, 500);
  }
  if (partner && partner.stripe_account_id && partner.stripe_livemode === livemode && !partner.payouts_ready && deps.stripe) {
    try {
      partner = await refreshPartnerAccount(admin, deps.stripe, partner);
    } catch (err) {
      console.error(`[consumer-partner-get] ${user.id}: refresh ${errorMessage(err)}`);
    }
  }
  return json({ ok: true, partner: !!partner && !partner.deactivated_at, stripe_status: partnerStatus(partner, livemode) });
}

/** Re-reads the partner's account from Stripe and stores payouts_ready when
 *  it changed. Throws on a failed Stripe call or write. */
export async function refreshPartnerAccount(admin: SupabaseClient, stripe: StripeCall, partner: PartnerRow): Promise<PartnerRow> {
  if (!partner.stripe_account_id) return partner;
  const account = await stripe("GET", `accounts/${partner.stripe_account_id}`);
  const ready = payoutsReadyFrom(account);
  if (ready === partner.payouts_ready) return partner;
  const { error } = await admin
    .from("partners")
    .update({ payouts_ready: ready })
    .eq("id", partner.id)
    .eq("stripe_account_id", partner.stripe_account_id);
  if (error) throw new Error(`partners update: ${error.message}`);
  return { ...partner, payouts_ready: ready };
}

/** The Connect webhook's account.updated for a partner's account. Stripe
 *  does not order deliveries, so the event's own object is not trusted: the
 *  account is read from Stripe now and payouts_ready set from it, which makes
 *  a late or repeated event harmless. Throws on a failure (the webhook
 *  answers 500 and Stripe retries). */
export async function applyPartnerAccountUpdate(admin: SupabaseClient, stripe: StripeCall, partner: PartnerRow): Promise<{ payouts_ready: boolean }> {
  const after = await refreshPartnerAccount(admin, stripe, partner);
  return { payouts_ready: after.payouts_ready };
}
