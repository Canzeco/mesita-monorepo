import { NextResponse } from "next/server";
import { isPlaceId } from "./place-id";
import { isSameOriginRequest } from "./same-origin";

/** A POST only this site's own page may send, naming the place it is about. */
export async function readPost(request: Request): Promise<{ place: string; body: Record<string, unknown> } | NextResponse> {
  if (!isSameOriginRequest(request.headers, new URL(request.url).origin)) return NextResponse.json({ ok: false }, { status: 403 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || !isPlaceId(body.place)) return NextResponse.json({ ok: false }, { status: 400 });
  return { place: body.place, body };
}
