import { NextResponse } from "next/server";
import type { Answered } from "@/lib/bill";
import { callEF } from "@/lib/ef";
import { isPlaceId } from "@/lib/place-id";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

const ACTIONS = ["accept", "decline", "not_mine", "cancel"];

// The guest's answer to the bill on screen. An accept must say its version and
// whether it takes credit: nothing about money is filled in here. No card.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const { bill, action, version, use_credits: useCredits } = p.body;
  const accept = action === "accept";
  const versioned = accept || action === "decline";
  if (!isPlaceId(bill) || !ACTIONS.includes(String(action)) || (versioned && !Number.isInteger(version)) || (accept && typeof useCredits !== "boolean")) {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const r = await callEF(await createServerSupabase(), "consumer-bill-answer", {
    bill_id: bill,
    action,
    ...(versioned ? { version } : {}),
    ...(accept ? { use_credits: useCredits } : {}),
  });
  // A fault or silence says nothing about the bill: it may have been paid.
  const answered: Answered = r.ok ? { ok: true } : { ok: false, code: r.code, lost: r.status === 0 || r.status >= 500 };
  return NextResponse.json(answered);
}
