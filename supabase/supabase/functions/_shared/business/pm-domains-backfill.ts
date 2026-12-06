// The payment-domain backfill behind admin-pm-domains-register (MESITA-6155):
// every connected account that can charge in this mode, one at a time, in place
// id order, read a page at a time. It stops at a time budget and hands back the
// last place id handled, so the caller resumes with `after` instead of one
// request running every account.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type DomainReport, registerAndStamp } from "./pm-domains.ts";
import type { StripeCall } from "../integrations/stripe/stripe.ts";

/** Accounts read per page, and the time the loop may run before it hands back a cursor. */
const PAGE = 200;
export const BACKFILL_BUDGET_MS = 100_000;

export async function backfillPmDomains(
  admin: SupabaseClient,
  stripe: StripeCall,
  opts: { livemode: boolean; placeId: string | null; after: string | null; budgetMs?: number; nowMs?: () => number },
): Promise<Response> {
  const { livemode, placeId } = opts;
  const now = opts.nowMs ?? Date.now;
  const budget = opts.budgetMs ?? BACKFILL_BUDGET_MS;
  const startedMs = now();
  const accounts: DomainReport[] = [];
  let cursor = opts.after;
  let done = true;
  paging: while (true) {
    let q = admin.from("place_payment_accounts").select("place_id, stripe_account_id").eq("livemode", livemode).eq("charges_enabled", true)
      .order("place_id", { ascending: true }).limit(PAGE);
    if (placeId) q = q.eq("place_id", placeId);
    if (cursor) q = q.gt("place_id", cursor);
    const { data, error } = await q;
    if (error) {
      console.error("[admin-pm-domains-register] place_payment_accounts", error.message);
      return json({ ok: false, error: `place_payment_accounts: ${error.message}` }, 500);
    }
    const page = (data ?? []) as Array<{ place_id: string; stripe_account_id: string }>;
    for (const a of page) {
      if (now() - startedMs > budget) {
        done = false;
        break paging;
      }
      try {
        accounts.push(await registerAndStamp(admin, stripe, { placeId: a.place_id, accountId: a.stripe_account_id, livemode, force: true }));
      } catch (err) {
        accounts.push({ place_id: a.place_id, account_id: a.stripe_account_id, apple_pay: false, google_pay: false, error: String(err).slice(0, 200) });
      }
      cursor = a.place_id;
    }
    if (page.length < PAGE) break;
  }
  console.log("[admin-pm-domains-register]", JSON.stringify({
    livemode,
    accounts: accounts.length,
    done,
    apple_pay: accounts.filter((a) => a.apple_pay).length,
    google_pay: accounts.filter((a) => a.google_pay).length,
    errors: accounts.filter((a) => a.error).length,
  }));
  return json({ ok: true, livemode, accounts, done, ...(done ? {} : { next_after: cursor }) });
}
