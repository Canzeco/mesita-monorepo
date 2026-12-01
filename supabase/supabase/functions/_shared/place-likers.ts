// Home's white "like this" bar (MESITA-5226, Pato 2026-11-29: "just show the
// last 3 persons that liked the place, whatever the profile picture is. If
// they don't have, then age and sex").
//
// One read per catalog page (place_recent_likers, service_role): per place the
// non-private likers, the newest WITH A PHOTO first, then the newest without
// one (MESITA-5344, Pato: "use the last 3 people with profile photo … then the
// last person with no profile photo"), and the total. Each face is the
// photo when there is one, else age and sex for the face's drawing, and the
// VIP crown. No id, no name. A failed read is logged and the page ships with
// `likes: null` everywhere: the bar is decoration, never a reason to fail Home.

import { toClass, type ConsumerClass } from "./place-activity.ts";
import { shownAge, type ShownSex, shownSex } from "./social-level.ts";

export const LIKE_FACES = 3;

export type LikeFace = {
  avatarUrl: string | null;
  sex: ShownSex | null;
  age: number | null;
  guestClass: ConsumerClass;
};

export type PlaceLikes = { total: number; faces: LikeFace[] };

export type LikerRow = {
  place_id: string;
  avatar_url: string | null;
  sex: string | null;
  birth_year: number | null;
  guest_class: string | null;
  total: number | string | null;
};

/** The rows grouped by place, in the SQL's order (newest first). */
export function likesByPlace(rows: LikerRow[], now: Date = new Date()): Map<string, PlaceLikes> {
  const out = new Map<string, PlaceLikes>();
  for (const r of rows) {
    let entry = out.get(r.place_id);
    if (!entry) {
      entry = { total: Number(r.total ?? 0), faces: [] };
      out.set(r.place_id, entry);
    }
    if (entry.faces.length >= LIKE_FACES) continue;
    entry.faces.push({
      avatarUrl: typeof r.avatar_url === "string" && r.avatar_url.trim() !== "" ? r.avatar_url : null,
      sex: shownSex(r.birth_year, r.sex, now),
      age: shownAge(r.birth_year, now),
      guestClass: toClass(r.guest_class),
    });
  }
  for (const entry of out.values()) {
    if (!Number.isFinite(entry.total) || entry.total < entry.faces.length) entry.total = entry.faces.length;
  }
  return out;
}

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
};

/** The page's likes, or null when the read failed (logged). */
export async function readRecentLikers(
  admin: RpcClient,
  placeIds: string[],
  log: Record<string, unknown> = {},
): Promise<Map<string, PlaceLikes> | null> {
  const ids = [...new Set(placeIds)].slice(0, 100);
  if (ids.length === 0) return new Map();
  try {
    const { data, error } = await admin.rpc("place_recent_likers", { p_place_ids: ids, p_limit: LIKE_FACES });
    if (error) throw new Error(error.message);
    return likesByPlace((data ?? []) as LikerRow[]);
  } catch (err) {
    console.error(JSON.stringify({
      fn: "consumer-web-list-catalog",
      event: "likes_read_failed",
      ...log,
      message: err instanceof Error ? err.message : String(err),
    }));
    return null;
  }
}

/** Each place with its `likes` (null without any, or when the read failed). */
export function withLikes<T extends { id: string }>(
  places: T[],
  likes: Map<string, PlaceLikes> | null,
): Array<T & { likes: PlaceLikes | null }> {
  return places.map((p) => ({ ...p, likes: likes?.get(p.id) ?? null }));
}
