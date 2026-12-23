import { NextResponse } from "next/server";
import { phoneOnly } from "@/lib/details";
import { enter } from "@/lib/enter";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// The phone code is checked in the browser, so Supabase's limits count the
// guest's address and not this server's. The browser keeps nothing: it hands
// the session here, and from now on only the server holds it.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const { access_token, refresh_token } = p.body;
  if (typeof access_token !== "string" || typeof refresh_token !== "string") return NextResponse.json({ ok: false }, { status: 400 });
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.setSession({ access_token, refresh_token });
  if (error) {
    console.error("[rewards session]", { code: error.code ?? null, status: error.status ?? null });
    return NextResponse.json({ outcome: "failed", signedIn: false });
  }
  const entered = await enter(supabase, p.place);
  return NextResponse.json({ ...entered, signedIn: entered.outcome !== "closed", phoneOnly: phoneOnly(data.user?.app_metadata) });
}
