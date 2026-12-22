// Capabilities (MESITA-7700; Pato, 2026-12-22): five switches, for all of
// Mesita and never per place, that hide a whole product everywhere. "They are
// hidden, not deleted": off removes every door and screen of the product, on
// brings it all back, and no row is ever deleted or changed by the switch.
//
// THE one reader of public.app_config.capabilities_config. The stored blob is
// { "<capability>": true | false }; a key holding a boolean is that state and
// anything else (a missing key, a missing row, a failed read) is the
// capability's DEFAULT below. A capability is a product that exists, so a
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
// column: consumer-profile-get and business-identity-get answer
// `capabilities`, and the reads that draw a product's doors (the place, the
// feeds) answer without them.
//
// What each switch hides is docs/admins/capabilities.md.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "./http.ts";

type CapabilityInfo = {
  /** The name on Admin › Capabilities. */
  label: string;
  /** The state with no stored value. */
  unset: boolean;
  /** What a refused door says. */
  refusal: string;
};

/** Every capability, in the page's order. A name that is not here is not one. */
export const CAPABILITIES = {
  reservations: { label: "Reservations", unset: true, refusal: "Reservations are not available right now." },
  payments: { label: "Payments", unset: true, refusal: "Payments are not available right now." },
  // Card, the place's own Mesita card, is designed and not built, as Rewards.
  card: { label: "Card", unset: false, refusal: "The card is not available right now." },
  premier: { label: "Premier", unset: true, refusal: "Premier is not available right now." },
  // Rewards is designed and not built: the switch is stored so the pages read
  // it from their first day (docs/admins/capabilities.md).
  rewards: { label: "Rewards", unset: false, refusal: "Rewards are not available right now." },
} as const satisfies Record<string, CapabilityInfo>;

export type CapabilityName = keyof typeof CAPABILITIES;

export const CAPABILITY_NAMES = Object.keys(CAPABILITIES) as CapabilityName[];

export type CapabilityStates = Record<CapabilityName, boolean>;

/** Mesita with no switch touched. */
export const CAPABILITY_DEFAULTS: CapabilityStates = Object.fromEntries(
  CAPABILITY_NAMES.map((n) => [n, CAPABILITIES[n].unset]),
) as CapabilityStates;

/** The stored blob as every capability's state: a stored boolean, else the default. */
export function capabilitiesFrom(raw: unknown): CapabilityStates {
  const stored = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = {} as CapabilityStates;
  for (const name of CAPABILITY_NAMES) {
    const v = Object.hasOwn(stored, name) ? stored[name] : undefined;
    out[name] = typeof v === "boolean" ? v : CAPABILITIES[name].unset;
  }
  return out;
}

/** Every capability's state, read now. A failed read reads as the defaults. */
export async function readCapabilities(admin: SupabaseClient): Promise<CapabilityStates> {
  try {
    const { data, error } = await admin.from("app_config").select("capabilities_config").eq("id", 1).maybeSingle();
    if (error) {
      console.error("[capabilities] read failed; every capability reads as its default:", error.message);
      return { ...CAPABILITY_DEFAULTS };
    }
    return capabilitiesFrom((data as { capabilities_config?: unknown } | null)?.capabilities_config);
  } catch (e) {
    console.error("[capabilities] read threw; every capability reads as its default:", e instanceof Error ? e.message : String(e));
    return { ...CAPABILITY_DEFAULTS };
  }
}

/** Whether one capability is on, read now. */
export async function capabilityOn(admin: SupabaseClient, name: CapabilityName): Promise<boolean> {
  return (await readCapabilities(admin))[name];
}

/** The body a door answers while its capability is off. */
export function capabilityOffBody(name: CapabilityName) {
  return { ok: false, code: "not_available", capability: name, error: CAPABILITIES[name].refusal } as const;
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
