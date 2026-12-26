// Operator lifecycle ledger (MESITA-2745): Create · Update · Enrich · Edit.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

const ADMIN_OPERATOR_VERBS = [
  "create",
  "update",
  "enrich",
  "edit",
] as const;
type AdminOperatorVerb = (typeof ADMIN_OPERATOR_VERBS)[number];

const ADMIN_OPERATOR_OUTCOMES = ["succeeded", "failed"] as const;
type AdminOperatorOutcome = (typeof ADMIN_OPERATOR_OUTCOMES)[number];

export type AdminOperatorEventInsert = {
  verb: AdminOperatorVerb;
  outcome: AdminOperatorOutcome;
  placeId?: string | null;
  actorUserId: string | null;
  source: string;
  detail?: Record<string, unknown>;
};

/** Best effort: a ledger miss is logged and never fails the admin action.
 *  A staff verification decision is the exception:
 *  place_verification_request_decide and place_member_revoke each write their
 *  own row in the decision's transaction (MESITA-6170, MESITA-7846). */
export async function recordAdminOperatorEvent(
  admin: SupabaseClient,
  rec: AdminOperatorEventInsert,
): Promise<void> {
  try {
    const { error } = await admin.from("admin_operator_events").insert({
      verb: rec.verb,
      outcome: rec.outcome,
      place_id: rec.placeId ?? null,
      actor_user_id: rec.actorUserId,
      source: rec.source,
      detail: rec.detail ?? {},
    });
    if (error) {
      console.error("[admin-operator-events] insert:", error.message);
    }
  } catch (err) {
    console.error(
      "[admin-operator-events] insert threw:",
      err instanceof Error ? err.message : err,
    );
  }
}

export type AdminOperatorEventRow = {
  id: number;
  verb: string;
  outcome: string;
  place_id: string | null;
  source: string;
  detail: Record<string, unknown> | null;
  created_at: string;
};

export type ActivityFeedItem = {
  id: string;
  at: string;
  line: string;
};

function operatorFeedLine(row: AdminOperatorEventRow): string {
  const detail = row.detail ?? {};
  const count = typeof detail.count === "number" ? detail.count : null;
  const action = typeof detail.action === "string" ? detail.action : null;
  const bits = [
    row.verb.charAt(0).toUpperCase() + row.verb.slice(1),
    row.outcome,
  ];
  if (count != null && count > 1) bits.push(`${count} places`);
  if (action) bits.push(action);
  if (row.place_id) bits.push(row.place_id.slice(0, 8));
  return bits.join(" · ");
}

function guestOpenFeedLine(row: {
  outcome: string;
  google_place_id: string;
  place_id: string | null;
}): string {
  const place = row.place_id ? row.place_id.slice(0, 8) : "—";
  return `Guest open · ${row.outcome} · ${row.google_place_id.slice(0, 12)}… · place ${place}`;
}

export function mergeActivityFeed(
  guestOpens: Array<{
    id: number;
    created_at: string;
    outcome: string;
    google_place_id: string;
    place_id: string | null;
  }>,
  operatorEvents: AdminOperatorEventRow[],
  limit = 50,
): ActivityFeedItem[] {
  const items: ActivityFeedItem[] = [
    ...guestOpens.map((row) => ({
      id: `open-${row.id}`,
      at: row.created_at,
      line: guestOpenFeedLine(row),
    })),
    ...operatorEvents.map((row) => ({
      id: `op-${row.id}`,
      at: row.created_at,
      line: operatorFeedLine(row),
    })),
  ];
  items.sort((a, b) => b.at.localeCompare(a.at));
  return items.slice(0, limit);
}
