// Capabilities (MESITA-7700): the five products a switch hides everywhere.
// The server owns the states and their defaults
// (_shared/core/capabilities.ts); this file is the page's order and names and
// the shape a read is coerced to.

/** `built` false: no page of it exists yet, so its switch cannot go on
 *  (MESITA-7738). It turns true in the PR that lands the page. */
export const CAPABILITY_ROWS = [
  { key: "reservations", label: "Reservations", built: true },
  { key: "payments", label: "Payments", built: true },
  { key: "card", label: "Card", built: false },
  { key: "premier", label: "Premier", built: true },
  { key: "rewards", label: "Rewards", built: false },
] as const;

export type CapabilityKey = (typeof CAPABILITY_ROWS)[number]["key"];
export type Capabilities = Record<CapabilityKey, boolean>;

/** What the page draws when the live states did not load: never saved. */
export const DEFAULT_CAPABILITIES: Capabilities = { reservations: true, payments: true, card: false, premier: true, rewards: false };

/** The server's answer as five booleans; a key it did not send keeps the default. */
export function coerceCapabilities(raw: unknown): Capabilities {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_CAPABILITIES };
  for (const { key } of CAPABILITY_ROWS) if (typeof o[key] === "boolean") out[key] = o[key] as boolean;
  return out;
}

/** Only the switches that moved: the server merges per key. */
export function changedCapabilities(next: Capabilities, saved: Capabilities): Partial<Capabilities> {
  const out: Partial<Capabilities> = {};
  for (const { key } of CAPABILITY_ROWS) if (next[key] !== saved[key]) out[key] = next[key];
  return out;
}
