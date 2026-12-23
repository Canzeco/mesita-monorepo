const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The place's QR is `/<place id>`; anything else is not a card. */
export function isPlaceId(v: unknown): v is string {
  return typeof v === "string" && UUID.test(v);
}
