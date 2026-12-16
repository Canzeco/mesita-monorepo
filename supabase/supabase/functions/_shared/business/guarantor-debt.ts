// The debt a guarantor answers for (MESITA-7130): what the place they signed
// for owes, and paying it, once its Commerce account ended. Dark behind the
// `commerce_terminate` flag.
//
// The person is the signed-in account, never the link: commerce_guarantor_account
// answers only who signed for that account. Their link's key, or the account
// their notice names, only says which one. Everyone else reads 404.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { isUuid } from "../places/place-id.ts";
import { type DebtView, readDebt, startDebtCheckout } from "./commerce-debt.ts";
import { TERMINATE_OFF, terminateOn } from "./commerce-terminate.ts";
import type { QuestionnaireLanguage } from "./credit-questionnaire.ts";
import { isGuarantorKey } from "./guarantor.ts";
import { sha256Hex } from "./payments-terms.ts";

type Account = {
  commerce_account_id: string;
  place_id: string;
  place_name: string;
  status: "payment_due" | "in_collection" | "clearing" | "settled";
  owed_cents: number;
  currency: string;
  terminated_at: string;
  signed_at: string;
};

const NOT_YOURS = { ok: false, code: "not_found", error: "There is nothing to pay here" } as const;

/** The account this person signed for, or the refusal: one answer for a wrong
 *  key, another person's account and an open one. */
async function mine(admin: SupabaseClient, userId: string, input: Record<string, unknown>): Promise<Account | Response> {
  if (!(await terminateOn(admin))) return json(TERMINATE_OFF, 404);
  const { key, commerce_account_id: accountId } = input;
  const byId = isUuid(accountId);
  if (!byId && !isGuarantorKey(key)) return json({ ok: false, code: "bad_request", error: "key or commerce_account_id is required" }, 400);
  const { data, error } = await admin.rpc("commerce_guarantor_account", {
    p_consumer_id: userId,
    p_commerce_account_id: byId ? accountId : null,
    p_token_hash: byId ? null : await sha256Hex(key as string),
  });
  if (error) throw new Error(`commerce_guarantor_account: ${error.message}`);
  return data ? data as Account : json(NOT_YOURS, 404);
}

/** The debt as the guarantor reads it: no guest, no number of guests, and not
 *  who started a payment. */
export async function readGuarantorDebt(
  admin: SupabaseClient,
  userId: string,
  input: Record<string, unknown>,
  read: typeof readDebt = readDebt,
): Promise<Response> {
  const account = await mine(admin, userId, input);
  if (account instanceof Response) return account;
  const debt: DebtView | null = await read(admin, account);
  // The read asks Stripe about an open Checkout, which may move the account.
  const now = await mine(admin, userId, input);
  const a = now instanceof Response ? account : now;
  const p = debt?.payment;
  const res = json({
    ok: true,
    debt: {
      commerce_account_id: a.commerce_account_id,
      place_name: a.place_name,
      status: a.status,
      owed_cents: Number(a.owed_cents),
      currency: a.currency.toUpperCase(),
      ended_at: a.terminated_at,
      signed_at: a.signed_at,
      quote: debt?.quote ?? null,
      blocked: debt?.blocked ?? null,
      payment: p ? { status: p.status, total_cents: p.total_cents, available_on: p.available_on, paid_at: p.paid_at } : null,
    },
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

/** Opens the Checkout that pays it, through the one start (startDebtCheckout). */
export async function startGuarantorDebt(
  admin: SupabaseClient,
  user: { id: string; email?: string | null },
  input: Record<string, unknown>,
  lang: QuestionnaireLanguage,
  start: typeof startDebtCheckout = startDebtCheckout,
): Promise<Response> {
  const account = await mine(admin, user.id, input);
  if (account instanceof Response) return account;
  return await start(
    admin,
    { placeId: account.place_id, accountId: account.commerce_account_id, returnUrl: input.return_url, lang },
    { paidBy: "guarantor", payerId: user.id, email: user.email || null },
    "consumer-guarantor-debt-start",
  );
}
