import { NextResponse } from "next/server";
import { parkGo } from "@/lib/go-cookie";
import { readPost } from "@/lib/post";
import { createServerSupabase } from "@/lib/supabase/server";

// Continue with Google, and Connect Google for a guest who came in by phone:
// the same trip, begun here so the one-time verifier is a cookie no script can
// read. The page then goes to the address this answers.
export async function POST(request: Request) {
  const p = await readPost(request);
  if (p instanceof NextResponse) return p;
  const link = p.body.link === true;
  const supabase = await createServerSupabase();
  const options = {
    // Bare: the address must match Supabase's list to the letter.
    redirectTo: `${new URL(request.url).origin}/auth/callback`,
    skipBrowserRedirect: true,
    queryParams: { prompt: "select_account" },
  };
  const { data, error } = link
    ? await supabase.auth.linkIdentity({ provider: "google", options })
    : await supabase.auth.signInWithOAuth({ provider: "google", options });
  if (error || !data?.url) {
    console.error("[rewards google]", { link, code: error?.code ?? null, status: error?.status ?? null });
    return NextResponse.json({ ok: false });
  }
  const res = NextResponse.json({ ok: true, url: data.url });
  parkGo(res, { place: p.place, intent: link ? "link" : "join" });
  return res;
}
