import { photoUrl } from "@mesita/place-profile/photo";
import { isReservable } from "@mesita/place-profile/lib/place-profile-actions";
import { callFunction } from "./functions";
import type { WeeklyHours } from "./slots";

/** What Go shows of a place, on top of every step. */
export type GoPlace = {
  id: string;
  name: string;
  area: string;
  photo: string | null;
  /** Its page on Mesita Guide. */
  href: string;
  timezone: string | null;
  hours: WeeklyHours | null;
  /** Whether Mesita can ask it for a table, as the server says. */
  reservable: boolean;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isPlaceId = (value: unknown): value is string => typeof value === "string" && UUID.test(value);

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const picture = (v: unknown) => (typeof v === "string" && v.startsWith("https://") ? v : null);

/** One place by its id or its slug; null when there is none. A read that
 *  fails throws: a blip never says a place does not exist. */
export async function readPlace(idOrSlug: string): Promise<GoPlace | null> {
  const answer = await callFunction<{ place?: Record<string, unknown> }>("consumer-place-get", { id: idOrSlug });
  if (!answer.ok && answer.status === 404) return null;
  const row = answer.ok ? answer.data.place : undefined;
  if (!row || !isPlaceId(row.id)) throw new Error("consumer-place-get failed");
  const photos = Array.isArray(row.photos) ? row.photos : [];
  const zone = text(row.zone);
  const city = text(row.city);
  return {
    id: row.id,
    name: text(row.name) || text(row.google_name),
    area: [zone, city === zone ? "" : city].filter(Boolean).join(", "),
    photo: photoUrl(picture(row.profile_photo) ?? picture(photos[0]), "card") ?? null,
    href: `https://mesita.ai/place/${encodeURIComponent(text(row.slug) || row.id)}`,
    timezone: text(row.timezone) || null,
    hours: row.hours && typeof row.hours === "object" ? (row.hours as WeeklyHours) : null,
    reservable: isReservable(row),
  };
}
