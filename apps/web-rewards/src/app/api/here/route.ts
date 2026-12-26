import { NextResponse } from "next/server";
import { readHere } from "@/lib/pay-read";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// The guest's credits at this place, and whether they can pay a bill here.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const here = await readHere(await createServerSupabase(), p.place);
  return here ? NextResponse.json(here) : NextResponse.json({ ok: false }, { status: 502 });
}
