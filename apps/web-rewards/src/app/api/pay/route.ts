import { NextResponse } from "next/server";
import { callEF } from "@/lib/ef";
import { readPay } from "@/lib/pay-read";
import { isPlaceId } from "@/lib/place-id";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// The guest's QR and the poll of their bill. `away` says the page is leaving
// the screen, so a locked phone does not end the checkout; it reads nothing.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const billId = isPlaceId(p.body.bill) ? p.body.bill : null;
  const supabase = await createServerSupabase();
  if (p.body.away === true) {
    if (billId) await callEF(supabase, "consumer-pay-code-get", { away: true, bill_id: billId, ...(p.body.at_table === true ? { at_table: true } : {}) });
    return NextResponse.json({ ok: true });
  }
  const read = await readPay(supabase, p.place, { mint: p.body.mint === true, billId });
  return read ? NextResponse.json(read) : NextResponse.json({ ok: false }, { status: 502 });
}
