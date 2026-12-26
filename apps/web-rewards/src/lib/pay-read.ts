import type { Bill, Credit, Here, PayCode, PayRead } from "./bill";
import { callEF } from "./ef";
import type { ServerSupabase } from "./supabase/server";

// Server only. The money doors are the phone's; this site adds one rule: the
// page is one place's, so nothing of another place leaves the server.

/** Pay Bill is on here, and this site may offer it (flag place_web_pay). Null
 *  when no answer came. */
export async function webPay(placeId: string): Promise<boolean | null> {
  const r = await callEF(null, "consumer-pay-place-name-get", { place_id: placeId });
  return r.ok ? r.data.web_pay === true : null;
}

type Balance = { place_id: string; currency: string; spendable_cents: number; pending_cents: number };

/** The guest's credits at this place alone. Null when they could not be read. */
export async function readHere(supabase: ServerSupabase, placeId: string): Promise<Here | null> {
  const pay = await webPay(placeId);
  if (pay === null) return null;
  if (!pay) return { pay: false, credits: [] };
  const r = await callEF(supabase, "consumer-wallet-get", {});
  if (!r.ok || !Array.isArray(r.data.balances)) return null;
  const credits: Credit[] = (r.data.balances as Balance[])
    .filter((b) => b.place_id === placeId)
    .map((b) => ({ currency: b.currency, spendable_cents: Math.max(b.spendable_cents, 0), pending_cents: Math.max(b.pending_cents, 0) }))
    .filter((b) => b.spendable_cents > 0 || b.pending_cents > 0);
  return { pay: true, credits };
}

/** The guest's QR and their bill at this place. `mint` is asked only where the
 *  page may offer Pay Bill; a bill already open is read whatever the switch. */
export async function readPay(supabase: ServerSupabase, placeId: string, ask: { mint: boolean; billId: string | null }): Promise<PayRead | null> {
  const on = ask.mint ? await webPay(placeId) : true;
  if (on === null) return null;
  const r = await callEF(supabase, "consumer-pay-code-get", {
    ...(ask.mint && on ? { mint: true, place_id: placeId } : {}),
    ...(ask.billId ? { bill_id: ask.billId } : {}),
  });
  // Payments are off and no bill is followed.
  if (!r.ok) return r.code === "not_available" ? { code: null, bill: null, limited: false, off: true, server_time: "" } : null;
  const bill = (r.data.bill ?? null) as Bill | null;
  return {
    code: (r.data.code ?? null) as PayCode | null,
    bill: bill?.place.id === placeId ? bill : null,
    off: !on,
    limited: r.data.checkout_limit === true,
    server_time: String(r.data.server_time ?? ""),
  };
}
