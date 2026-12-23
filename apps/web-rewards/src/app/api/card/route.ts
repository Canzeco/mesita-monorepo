import { NextResponse, type NextRequest } from "next/server";
import { readCard } from "@/lib/card-read";
import { isPlaceId } from "@/lib/place-id";
import { createServerSupabase } from "@/lib/supabase/server";

// The open page's re-read of its card.
export async function GET(request: NextRequest) {
  const place = request.nextUrl.searchParams.get("place");
  if (!isPlaceId(place)) return NextResponse.json({ ok: false }, { status: 400 });
  return NextResponse.json(await readCard(await createServerSupabase(), place), { headers: { "Cache-Control": "no-store" } });
}
