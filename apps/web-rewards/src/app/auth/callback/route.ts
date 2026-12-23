import { NextResponse, type NextRequest } from "next/server";
import { enter } from "@/lib/enter";
import { type Go, readGo, spendGo } from "@/lib/go-cookie";
import { createServerSupabase } from "@/lib/supabase/server";

// Google comes back here. The code becomes the session cookies, the guest's
// row is made, and the card the press was for is joined. Whatever happens, the
// guest lands on the place's page they left, and the parked press is spent.
export async function GET(request: NextRequest) {
  const go = readGo(request.cookies);
  const to = await land(request, go);
  const res = NextResponse.redirect(new URL(to, request.nextUrl.origin));
  spendGo(res);
  return res;
}

async function land(request: NextRequest, go: Go | null): Promise<string> {
  // No press behind this visit: a replay, or a link someone made up.
  if (!go) return "/";
  const page = `/${go.place}`;
  const q = request.nextUrl.searchParams;
  const code = q.get("code");
  if (!code) {
    // Changing one's mind is not an error.
    if (q.get("error") === "access_denied" && !q.get("error_code")) return page;
    const why = q.get("error_code") ?? q.get("error") ?? "no_code";
    if (why === "identity_already_exists") return `${page}?note=taken`;
    return `${page}?note=google&ref=${logged(why)}`;
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return `${page}?note=google&ref=${logged(error.code ?? "exchange")}`;
  if (go.intent === "link") return `${page}?note=linked`;
  const r = await enter(supabase, go.place);
  if (r.outcome === "ask") return `${page}?ask=${r.missing.join(".")}`;
  if (r.outcome === "closed") return `${page}?note=closed`;
  if (r.outcome === "failed") return `${page}?note=unsaved`;
  return page;
}

/** The provider's code and an id for it, never the code Google sent. */
function logged(why: string): string {
  const id = crypto.randomUUID().slice(0, 8);
  console.error("[rewards callback]", { ref: id, code: why.slice(0, 60) });
  return id;
}
