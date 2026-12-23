import { NextResponse } from "next/server";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// This browser only, never the guest's phone app or other browsers.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: "local" });
  return NextResponse.json({ ok: true });
}
