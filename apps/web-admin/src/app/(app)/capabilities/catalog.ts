// Capabilities (MESITA-7700): the five products a switch hides everywhere,
// and the Rewards test places beside them (MESITA-7740). The server owns the
// states, their defaults and the list (_shared/core/capabilities.ts); this
// file is the page's order and names and the shape a read is coerced to.

export const CAPABILITY_ROWS = [
  { key: "reservations", label: "Reservations" },
  { key: "payments", label: "Payments" },
  { key: "card", label: "Card" },
  { key: "premier", label: "Premier" },
  { key: "rewards", label: "Rewards" },
] as const;

export type CapabilityKey = (typeof CAPABILITY_ROWS)[number]["key"];

/** The server refuses a longer list (REWARDS_TEST_PLACES_MAX). */
export const TEST_PLACES_MAX = 20;

/** The section as the page holds it: five switches, and the ids of the places
 *  where Rewards works while its switch is off. */
export type Capabilities = Record<CapabilityKey, boolean> & { rewards_test_places: string[] };

/** A place the admin can put on the list. */
export type PlaceChoice = { id: string; name: string; address: string | null };

/** What the page draws when the live states did not load: never saved. */
export const DEFAULT_CAPABILITIES: Capabilities = {
  reservations: true,
  payments: true,
  card: false,
  premier: true,
  rewards: false,
  rewards_test_places: [],
};

/** The server's answer; a key it did not send keeps the default. */
export function coerceCapabilities(raw: unknown): Capabilities {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_CAPABILITIES };
  for (const { key } of CAPABILITY_ROWS) if (typeof o[key] === "boolean") out[key] = o[key] as boolean;
  const list = Array.isArray(o.rewards_test_places) ? o.rewards_test_places : [];
  out.rewards_test_places = [...new Set(list.filter((id): id is string => typeof id === "string"))];
  return out;
}

/** The same places, in any order. */
export function sameTestPlaces(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id) => b.includes(id));
}

/** Only what moved: the server merges per key. The list goes whole, and only
 *  when it changed, so saving a switch never writes over a list another tab
 *  edited. */
export function changedCapabilities(next: Capabilities, saved: Capabilities): Partial<Capabilities> {
  const out: Partial<Capabilities> = {};
  for (const { key } of CAPABILITY_ROWS) if (next[key] !== saved[key]) out[key] = next[key];
  if (!sameTestPlaces(next.rewards_test_places, saved.rewards_test_places)) out.rewards_test_places = next.rewards_test_places;
  return out;
}
