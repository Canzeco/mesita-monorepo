import { NextResponse } from "next/server";
import { enter } from "@/lib/enter";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// Get the card, for a guest who is already signed in. It runs the whole way in
// again, so it also finishes a sign-in whose second half failed.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  return NextResponse.json(await enter(await createServerSupabase(), p.place));
}
