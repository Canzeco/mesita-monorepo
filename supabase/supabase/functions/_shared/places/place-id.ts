// Column remap for the 20260825005000 project_id → place_id cutover.
// The reservation document type (ReservationDoc) still speaks `project_id` so
// HTTP JSON and existing call sites do not move. Postgres columns are
// `place_id`. The write doors are the only place the two names meet.

export function toPlaceIdPatch(
  patch: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    out[key === "project_id" ? "place_id" : key] = value;
  }
  return out;
}

export function remapPlaceIdIdent(name: string): string {
  if (name === "project_id") return "place_id";
  return name;
}

export function remapPlaceIdSelect(select: string): string {
  return select.replace(/\bproject_id\b/g, "place_id");
}

export function fromPlaceIdRow(
  row: Record<string, unknown> | null,
): Record<string, unknown> | null {
  if (!row) return null;
  const out: Record<string, unknown> = { ...row };
  if ("place_id" in out) out.project_id = out.place_id;
  return out;
}

export function rowPlaceId(
  row: { place_id?: string | null; project_id?: string | null },
): string | null {
  return row.place_id ?? row.project_id ?? null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A canonical 8-4-4-4-12 hex UUID string (any case). */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v);
}

/** The longest Google place id any add door takes. */
export const GOOGLE_PLACE_ID_MAX = 300;

/** A Google place id from a request body: trimmed, 1..GOOGLE_PLACE_ID_MAX
 *  characters, else null. The one rule every add door shares. */
export function parseGooglePlaceId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const id = v.trim();
  return id.length > 0 && id.length <= GOOGLE_PLACE_ID_MAX ? id : null;
}
