// The 8-digit reference code every reservation ticket carries (Product rule,
// 2026-07-27): human-readable, speakable over the phone, and safe to expose —
// it identifies a ticket to places and guests without leaking the row id.
// Range 10000000–99999999 so it is always exactly 8 digits with no leading
// zero. Uniqueness is enforced by the unique index on reservations; insertCapped
// (reservation-book.ts) retries with a fresh code on the (astronomically rare)
// collision.
export function generateReservationCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(10000000 + (buf[0] % 90000000));
}
