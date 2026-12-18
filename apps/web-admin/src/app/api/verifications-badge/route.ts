import { NextResponse } from "next/server";
import { listVerifications } from "@/app/(app)/verifications/actions";

// The sidebar's Verifications badge (MESITA-7323): how many requests wait,
// read on every navigation like Reports' (MESITA-7148). A failed read answers
// 502, so the rail shows "?".
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await listVerifications();
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 502 });
  return NextResponse.json({ ok: true, count: r.pending.length });
}
