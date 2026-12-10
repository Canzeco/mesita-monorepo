// A team member's phone notifications for a place (MESITA-6552): one switch
// per event, each member's own. The server's events and defaults are
// supabase/.../_shared/business/team-push.ts; business-place-get reads them
// and business-notifications-set writes them.

export const TEAM_NOTIFICATION_EVENTS = ["new_bid", "voucher_sold", "table_request", "payout"] as const;

export type TeamNotificationEvent = (typeof TEAM_NOTIFICATION_EVENTS)[number];

export type TeamNotifications = Record<TeamNotificationEvent, boolean>;

/** The server's answer as every switch; null when it sent none (Mesita
 *  staff, a failed read). An event it left out reads on, the server's
 *  default. */
export function readTeamNotifications(raw: unknown): TeamNotifications | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const out = {} as TeamNotifications;
  for (const e of TEAM_NOTIFICATION_EVENTS) out[e] = r[e] !== false;
  return out;
}
