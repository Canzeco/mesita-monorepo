import { NextResponse } from "next/server";
import { efInvoke } from "@/lib/supabase-ef";

// The sidebar's Credit lines badge (MESITA-5409): pending count and the
// oldest pending request's signing time. Read on every navigation.
export const dynamic = "force-dynamic";

export async function GET() {
  const r = await efInvoke<{ pending?: { count?: number; oldest_signed_at?: string | null } }>(
    "admin-web-list-credit-lines",
    { status: "pending" },
  );
  if (!r.ok) return NextResponse.json({ ok: false }, { status: 200 });
  return NextResponse.json({
    ok: true,
    count: r.data.pending?.count ?? 0,
    oldest_signed_at: r.data.pending?.oldest_signed_at ?? null,
  });
}
