import { NextResponse, type NextRequest } from "next/server";
import { isPlaceId } from "@/lib/place-id";
import { isSameOriginRequest } from "@/lib/same-origin";
import { createServerSupabase } from "@/lib/supabase/server";
import { isWallet } from "@/lib/wallet";
import { readPass } from "@/lib/wallet-pass";

// The wallet button goes here, as a plain link: a phone opens a pass only
// from an address it went to. Apple's answer is the pass itself, which Wallet
// takes over; Google's is its own save page. Anything else goes back to the
// card with one sentence. Only this site's own page may send a guest here.
export async function GET(request: NextRequest, { params }: { params: Promise<{ wallet: string }> }) {
  const { wallet } = await params;
  const place = request.nextUrl.searchParams.get("place");
  if (!isWallet(wallet) || !isPlaceId(place)) return NextResponse.json({ ok: false }, { status: 400 });
  const back = NextResponse.redirect(new URL(`/${place}?note=wallet`, request.nextUrl.origin), 303);
  if (!isSameOriginRequest(request.headers, request.nextUrl.origin)) return back;
  const pass = await readPass(await createServerSupabase(), place, wallet);
  if (pass.kind === "url") return NextResponse.redirect(pass.url, 303);
  if (pass.kind !== "pkpass") return back;
  return new NextResponse(pass.bytes, {
    headers: { "Content-Type": "application/vnd.apple.pkpass", "Content-Disposition": 'attachment; filename="mesita-card.pkpass"', "Cache-Control": "no-store" },
  });
}
