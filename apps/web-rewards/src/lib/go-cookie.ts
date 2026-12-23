import type { NextResponse } from "next/server";
import { isPlaceId } from "./place-id";

// WHERE GOOGLE COMES BACK TO, and what the press was for. The OAuth address
// cannot carry it (Supabase's list of allowed addresses matches the query
// too), so the press parks it here for fifteen minutes and /auth/callback
// spends it. Joining follows this cookie and never the address, so a crafted
// link cannot put a signed-in guest on a card.

const NAME = "mr_go";
export type Go = { place: string; intent: "join" | "link" };

export function parkGo(res: NextResponse, go: Go): void {
  res.cookies.set(NAME, `${go.intent}.${go.place}`, { path: "/", httpOnly: true, secure: true, sameSite: "lax", maxAge: 15 * 60 });
}

export function readGo(cookies: { get(name: string): { value: string } | undefined }): Go | null {
  const [intent, place] = (cookies.get(NAME)?.value ?? "").split(".");
  return (intent === "join" || intent === "link") && isPlaceId(place) ? { intent, place } : null;
}

export function spendGo(res: NextResponse): void {
  res.cookies.delete({ name: NAME, path: "/" });
}
