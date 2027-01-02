// consumer-plan-get's work past the door (MESITA-5448): the guest's month of
// reservations, used against their cap. The function keeps its name from the
// paid plan it once read (docs/future/mesita-one.md): installed phones call it.

import { failWithRequestId, json } from "../core/http.ts";
import type { UserRequest } from "../core/request.ts";
import { monthlyReservationCap, reservationsThisMonth } from "../reservations/reservation-cap.ts";
import { planFlags } from "../reservations/plan-flags.ts";
import { DEFAULT_ZONE, zoneMonthStart } from "../core/local-time.ts";

/** This month's count against its cap, and the Reserve page's flags. */
export async function readPlan(ctx: UserRequest): Promise<Response> {
  const { admin, user } = ctx;

  const { data: row, error } = await admin.from("consumers").select("reservation_cap_override").eq("id", user.id).maybeSingle();
  if (error) return failWithRequestId("consumer-plan-get", "Couldn't load your reservations. Try again.", error.message);
  if (!row) return json({ ok: false, code: "no_account", error: "Sign in to see your reservations." }, 404);

  let used: number;
  let cap: number | null;
  try {
    [used, cap] = await Promise.all([
      reservationsThisMonth(admin, user.id, zoneMonthStart(new Date(), DEFAULT_ZONE).toISOString()),
      monthlyReservationCap(admin, row),
    ]);
  } catch (err) {
    return failWithRequestId("consumer-plan-get", "Couldn't load your reservations. Try again.", err);
  }

  // The testing switch, read as consumer-reservation-create reads it
  // (_shared/reservations/plan-flags.ts). A failed read leaves the flags out.
  const { data: settingsRow, error: settingsError } = await admin
    .from("app_config")
    .select("reservations_config")
    .eq("id", 1)
    .maybeSingle();
  const flags = planFlags(row, cap, settingsRow?.reservations_config, !!settingsError);

  return json({
    ok: true,
    // No cap answers 0 with cap_lifted: phone builds need a number here.
    cap: cap ?? 0,
    used,
    ...(flags ?? {}),
  });
}
