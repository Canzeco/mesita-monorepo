import { NextResponse, type NextRequest } from "next/server";
import { storeForUserAgent } from "@/lib/app-stores";

// /consumer-app: GETTING THE APP (MESITA-6431, MESITA-6620). The address the
// QR codes encode, so it never changes. A phone goes to its own store once
// that store's address is set (`lib/app-stores.ts`); everyone else, and any
// phone with `?all`, goes to Mesita App on the Mesita page (MESITA-8123, MESITA-8144).
export function GET(request: NextRequest): NextResponse {
  const { searchParams } = request.nextUrl;
  const store = searchParams.has("all")
    ? null
    : storeForUserAgent(request.headers.get("user-agent"));
  return NextResponse.redirect(
    store ?? new URL("/mesita#app", request.nextUrl),
    307,
  );
}
