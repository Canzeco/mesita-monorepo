"use server";

// Server actions for the `money` section of admin-config-get /
// admin-config-update (MESITA-5556): five keys of app_config.money_config,
// edited by the Money card on Admin › Offers (MESITA-5595). The server
// validates and merges; a save sends only the keys it changes, named from
// the section's key list (money-rules.ts), so a misspelt key cannot ship.
//
// THE 409. A save carries the `updatedAt` the page loaded, and that stamp is
// the whole app_config row's: a save of any other config section in between
// also answers 409 `config_conflict`. So on a 409 this reads the section
// again. When the keys being saved still hold what the page loaded, nobody
// touched them and the save is sent once more on the fresh stamp (the server
// merges per key, so the other save stays). When one of them moved, the save
// is refused with the code, and the page reloads before it can write over
// someone's change. The wallets compare as a set there (money-rules.ts), so
// the same wallets stored in another order are not a conflict.
//
// READS (MESITA-5657). One per page load: the page's server render calls
// getMoneyConfig and the card is seeded from it, with no second read on
// mount. The 409 re-read above is the only other one, and only on a 409. The
// section's read asks no rate provider and writes nothing, so neither waits
// on anything but app_config and the stored rates.

import { efInvoke } from "@/lib/supabase-ef";
import {
  moneyPayload,
  readMoneyFx,
  readMoneyLimits,
  readMoneyStatus,
  untouchedSince,
  type MoneyConfig,
  type MoneyFxRow,
  type MoneyLimits,
  type MoneyStatus,
} from "./money-rules";

type MoneyAnswer = { config: MoneyConfig; updatedAt: string | null; limits?: unknown; fx?: unknown; status?: unknown };

/** A failure keeps the server's code and status, so the card tells a
 *  conflict from a refusal without reading the sentence. */
type MoneyFailure = { ok: false; error: string; code: string | null; status: number };

export type MoneyRead =
  | { ok: true; config: MoneyConfig; updatedAt: string | null; limits: MoneyLimits | null; fx: MoneyFxRow[] | null; status: MoneyStatus | null }
  | MoneyFailure;
type MoneySave = { ok: true; config: MoneyConfig; updatedAt: string | null; limits: MoneyLimits | null } | MoneyFailure;

/** Shown when the save was refused: one of its keys changed since the page loaded. */
const CONFLICT = "Someone changed these settings since this page loaded. Reload, then save again.";

export async function getMoneyConfig(): Promise<MoneyRead> {
  const r = await efInvoke<MoneyAnswer>("admin-config-get", { section: "money" });
  if (!r.ok) return { ok: false, error: r.error, code: r.code, status: r.status };
  return {
    ok: true,
    config: r.data.config,
    updatedAt: r.data.updatedAt ?? null,
    limits: readMoneyLimits(r.data.limits),
    fx: readMoneyFx(r.data.fx),
    status: readMoneyStatus(r.data.status),
  };
}

/** Saves only the keys in `changes`. `expectedUpdatedAt` is the `updatedAt`
 *  the page loaded and `loaded` what the page holds as stored: a save over a
 *  newer value of one of its own keys is refused (409 `config_conflict`). */
export async function updateMoneyConfig(
  changes: Partial<MoneyConfig>,
  expectedUpdatedAt: string | null,
  loaded: MoneyConfig,
): Promise<MoneySave> {
  const config = moneyPayload(changes);
  const keys = Object.keys(config);
  if (keys.length === 0) return { ok: false, error: "Nothing to save.", code: null, status: 0 };
  const send = (stamp: string | null) =>
    efInvoke<MoneyAnswer>("admin-config-update", {
      section: "money",
      config,
      ...(stamp ? { expectedUpdatedAt: stamp } : null),
    });

  let r = await send(expectedUpdatedAt);
  if (!r.ok && (r.status === 409 || r.code === "config_conflict")) {
    const fresh = await efInvoke<MoneyAnswer>("admin-config-get", { section: "money" });
    if (!fresh.ok || !fresh.data.updatedAt || !untouchedSince(keys, loaded, fresh.data.config)) {
      return { ok: false, error: CONFLICT, code: "config_conflict", status: 409 };
    }
    r = await send(fresh.data.updatedAt);
    if (!r.ok && (r.status === 409 || r.code === "config_conflict")) {
      return { ok: false, error: CONFLICT, code: "config_conflict", status: 409 };
    }
  }
  if (!r.ok) return { ok: false, error: r.error, code: r.code, status: r.status };
  return { ok: true, config: r.data.config, updatedAt: r.data.updatedAt ?? null, limits: readMoneyLimits(r.data.limits) };
}
