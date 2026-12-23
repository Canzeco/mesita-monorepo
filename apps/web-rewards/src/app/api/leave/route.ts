import { NextResponse } from "next/server";
import { callEF } from "@/lib/ef";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// The page reads the card again whatever this answers: that read is the truth.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const r = await callEF(await createServerSupabase(), "consumer-reward-leave", { place_id: p.place });
  return NextResponse.json({ ok: r.ok });
}
