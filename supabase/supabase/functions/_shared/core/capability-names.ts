// CAPABILITIES (MESITA-7700): Admin console › Capabilities holds five global
// switches, each hiding a whole product everywhere. Hidden, never deleted:
// switched back on, everything returns. The Edge Functions refuse while one
// is off (404 `not_available`) and the reads say which are on:
// consumer-profile-get at `capabilities`, consumer-place-get at
// `place.capabilities`. A client draws nothing that starts something of a
// product that is off, and keeps what the person already holds.
//
// THE ONE SOURCE of the names and their defaults (MESITA-7724): `deno task
// sync-shared` copies this file to the phone and to the Edge Functions
// (_shared/core/capability-names.ts), and the guest web imports it. It
// imports nothing. Mesita Business and the admin console type their own
// (docs/admins/capabilities.md names every file).

export const CAPABILITY_NAMES = ["reservations", "payments", "card", "premier", "rewards"] as const;
export type CapabilityName = (typeof CAPABILITY_NAMES)[number];
export type Capabilities = Record<CapabilityName, boolean>;

/** What a read that names no capabilities means (an older server, a failed
 *  read, signed out): the products as they were before the switches. Card and Rewards
 *  are not built, so they are off. */
export const CAPABILITY_DEFAULTS: Capabilities = { reservations: true, payments: true, card: false, premier: true, rewards: false };

/** A read's `capabilities`, each missing or odd switch at its default. */
export function capabilitiesFrom(raw: unknown): Capabilities {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const out = { ...CAPABILITY_DEFAULTS };
  for (const name of CAPABILITY_NAMES) {
    const v = o[name];
    if (typeof v === "boolean") out[name] = v;
  }
  return out;
}

/** Is this product on, as the place's read says? No word reads the default. */
export function capabilityOn(
  place: { capabilities?: Partial<Capabilities> | null } | null | undefined,
  name: CapabilityName,
): boolean {
  const v = place?.capabilities?.[name];
  return typeof v === "boolean" ? v : CAPABILITY_DEFAULTS[name];
}
