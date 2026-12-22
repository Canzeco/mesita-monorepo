// Capabilities (MESITA-7700; Pato, 2026-12-22): five switches, for all of
// Mesita and never per place, that hide a whole product everywhere. "They are
// hidden, not deleted": off removes every door and screen of the product, on
// brings it all back, and no row is ever deleted or changed by the switch.
//
// THE one reader of public.app_config.capabilities_config. The stored blob is
// { "<capability>": true | false }; a key holding a boolean is that state and
// anything else (a missing key, a missing row, a failed read) is the
// capability's DEFAULT (capability-names.ts, a copy of the place package's). A capability is a product that exists, so a
// read that fails must not hide it or open it: it answers what Mesita is
// with no switch touched.
//
// Not a feature flag (_shared/core/flags.ts): a flag ships unfinished work
// dark, is off when missing and moves only by a migration. A capability is
// switched by an operator on Admin › Capabilities (the `capabilities` section
// of admin-config-update) and reads at the next request; nothing is cached.
//
// HIDDEN IN THE APPS, RUNNING IN THE BACK END (Pato: "everything keeps
// running, you only hide it in the UI"). No score, job, webhook, balance or
// clock reads a capability. The one exception: the doors that START
// something new (a purchase, a bid, a bill, a reservation) call
// `capabilityRefusal`, because an older phone build still draws the button. Clients get the answers, never the
// column: consumer-profile-get, business-identity-get and
// public-capabilities-get answer `capabilities`, and the reads that draw a
// product's doors (the place, the feeds) answer without them.
//
// What each switch hides is docs/admins/capabilities.md.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import {
  type Capabilities,
  capabilitiesFrom,
  CAPABILITY_DEFAULTS,
  CAPABILITY_NAMES,
  type CapabilityName,
} from "./capability-names.ts";
import { json } from "./http.ts";

export { CAPABILITY_DEFAULTS, CAPABILITY_NAMES, capabilitiesFrom };
export type { CapabilityName };
export type CapabilityStates = Capabilities;

/** What a refused door says. */
const REFUSALS: Record<CapabilityName, string> = {
  reservations: "Reservations are not available right now.",
  payments: "Payments are not available right now.",
  card: "The card is not available right now.",
  premier: "Premier is not available right now.",
  rewards: "Rewards are not available right now.",
};

/** Every capability's state, read now, or null when the read failed: for a
 *  caller that must not pass the defaults on as Mesita's answer. */
export async function readCapabilitiesStrict(admin: SupabaseClient): Promise<CapabilityStates | null> {
  try {
    const { data, error } = await admin.from("app_config").select("capabilities_config").eq("id", 1).maybeSingle();
    if (error) {
      console.error("[capabilities] read failed:", error.message);
      return null;
    }
    return capabilitiesFrom((data as { capabilities_config?: unknown } | null)?.capabilities_config);
  } catch (e) {
    console.error("[capabilities] read threw:", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Every capability's state, read now. A failed read reads as the defaults. */
export async function readCapabilities(admin: SupabaseClient): Promise<CapabilityStates> {
  return (await readCapabilitiesStrict(admin)) ?? { ...CAPABILITY_DEFAULTS };
}

/** Whether one capability is on, read now. */
export async function capabilityOn(admin: SupabaseClient, name: CapabilityName): Promise<boolean> {
  return (await readCapabilities(admin))[name];
}

/** The body a door answers while its capability is off. */
export function capabilityOffBody(name: CapabilityName) {
  return { ok: false, code: "not_available", capability: name, error: REFUSALS[name] } as const;
}

/**
 * THE lock on a product's doors: null while the capability is on, else the
 * 404 `not_available` to return before any read, write or Stripe call. The
 * code is the one a switched-off flag answers, so every client already shows
 * it as "not available".
 */
export async function capabilityRefusal(admin: SupabaseClient, name: CapabilityName): Promise<Response | null> {
  return (await capabilityOn(admin, name)) ? null : json(capabilityOffBody(name), 404);
}
