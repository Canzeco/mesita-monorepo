import { NextResponse } from "next/server";
import { listReports } from "@/app/(app)/reports/actions";

// The sidebar's Reports badge (MESITA-7148): how many reports are open, read
// on every navigation. A failed read answers 502, so the rail shows "?".
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await listReports(null, "open");
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: 502 });
  return NextResponse.json({ ok: true, count: Object.values(r.counts).reduce((sum, n) => sum + (n ?? 0), 0) });
}
