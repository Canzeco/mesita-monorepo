// Capabilities (MESITA-7700): the four products a switch hides everywhere.
// The server owns the states and their defaults (_shared/core/capabilities.ts);
// this file is the page's order and names and the shape a read is coerced to.
// Rewards left the page (MESITA-8170); the server's key stays, off, until its
// code goes.

export const CAPABILITY_ROWS = [
  { key: "reservations", label: "Reservations" },
  { key: "payments", label: "Payments" },
  { key: "card", label: "Card" },
  { key: "premier", label: "Premier" },
] as const;

export type CapabilityKey = (typeof CAPABILITY_ROWS)[number]["key"];

/** The section as the page holds it. */
export type Capabilities = Record<CapabilityKey, boolean>;

/** What the page draws when the live states did not load: never saved. */
export const DEFAULT_CAPABILITIES: Capabilities = {
  reservations: true,
  payments: true,
  card: false,
  premier: true,
};

/** The server's answer; a key it did not send keeps the default. */
export function coerceCapabilities(raw: unknown): Capabilities {
  const o = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_CAPABILITIES };
  for (const { key } of CAPABILITY_ROWS) if (typeof o[key] === "boolean") out[key] = o[key] as boolean;
  return out;
}

/** Only what moved: the server merges per key. */
export function changedCapabilities(next: Capabilities, saved: Capabilities): Partial<Capabilities> {
  const out: Partial<Capabilities> = {};
  for (const { key } of CAPABILITY_ROWS) if (next[key] !== saved[key]) out[key] = next[key];
  return out;
}
