"use server";

// Server actions for the `money` section of admin-config-get /
// admin-config-update (MESITA-5556): five keys of app_config.money_config.
// The server validates and merges; a save sends only the keys it changes.
// The cards that call these are a later issue. Until the Pay Bill reader
// lands, the two grace keys are stored, not enforced (KnobState: Not wired).

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";

export type MoneyConfig = {
  buying_paused: boolean;
  /** How long a guest pay ticket stays live: 5 to 120 minutes. */
  guest_pay_window_minutes: number;
  express_wallets: ("apple_pay" | "google_pay")[];
  /** How long a silent guest is tolerated mid-ticket: 5 to 600 seconds. */
  guest_grace_seconds: number;
  /** How long a silent waiter is tolerated mid-ticket: 5 to 600 seconds. */
  waiter_grace_seconds: number;
};

type MoneyAnswer = { config: MoneyConfig; updatedAt: string | null };
type MoneyResult = ActionResult<MoneyAnswer>;

export async function getMoneyConfig(): Promise<MoneyResult> {
  const r = await efInvoke<MoneyAnswer>("admin-config-get", { section: "money" });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: r.data.config, updatedAt: r.data.updatedAt ?? null };
}

/** Saves only the keys in `changes`. `expectedUpdatedAt` is the `updatedAt`
 *  the page loaded: a save over a newer one is refused, and the page reloads. */
export async function updateMoneyConfig(
  changes: Partial<MoneyConfig>,
  expectedUpdatedAt: string | null,
): Promise<MoneyResult> {
  const r = await efInvoke<MoneyAnswer>("admin-config-update", {
    section: "money",
    config: changes,
    ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
  });
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, config: r.data.config, updatedAt: r.data.updatedAt ?? null };
}
