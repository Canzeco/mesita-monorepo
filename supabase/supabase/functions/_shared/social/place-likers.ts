// Home's likes preview (MESITA-5226; ranked and stored, MESITA-5601,
// Genesis J2-J4: "Ana and 7,012 others like this").
//
// One read per 100 places of a catalog page (place_recent_likers, service_role): per place its
// three newest shown likes (place_like_preview, MESITA-7428) and the stored total (place_like_counts). Only
// members who are not private and not deleted come back. Each face is the
// photo when there is one, else initials, with age and sex for the face's
// drawing; `lead` is the first name of the newest. No id, and no name
// but the lead's. A failed read is logged and the page ships with
// `likes: null` everywhere: the bar is decoration, never a reason to fail Home.

import { errorMessage } from "../core/errors.ts";
import { chunked } from "../core/postgrest.ts";
import { shownAge, type ShownSex, shownSex } from "./social-level.ts";

const LIKE_FACES = 3;
/** `place_recent_likers` reads at most this many places a call. */
const LIKERS_CALL_MAX = 100;

type LikeFace = {
  avatarUrl: string | null;
  sex: ShownSex | null;
  age: number | null;
  /** One or two capital letters, for a face with no photo; null with no name. */
  initials: string | null;
};

/** `lead` names the first face (the newest like); null when that member
 *  gave no first name. A client that ignores `lead` and `initials` draws
 *  what it drew before them. */
export type PlaceLikes = { total: number; faces: LikeFace[]; lead: { name: string } | null };

type LikerRow = {
  place_id: string;
  avatar_url: string | null;
  sex: string | null;
  birth_year: number | null;
  total: number | string | null;
  /** Only on a place's first row. */
  first_name?: string | null;
  initials?: string | null;
};

const text = (v: unknown): string | null => typeof v === "string" && v.trim() !== "" ? v.trim() : null;

/** The rows grouped by place, in the SQL's order (newest first). */
export function likesByPlace(rows: LikerRow[], now: Date = new Date()): Map<string, PlaceLikes> {
  const out = new Map<string, PlaceLikes>();
  for (const r of rows) {
    let entry = out.get(r.place_id);
    if (!entry) {
      // The lead is the place's first row, and only that row carries a name.
      const name = text(r.first_name);
      entry = { total: Number(r.total ?? 0), faces: [], lead: name ? { name } : null };
      out.set(r.place_id, entry);
    }
    if (entry.faces.length >= LIKE_FACES) continue;
    entry.faces.push({
      avatarUrl: typeof r.avatar_url === "string" && r.avatar_url.trim() !== "" ? r.avatar_url : null,
      sex: shownSex(r.birth_year, r.sex, now),
      age: shownAge(r.birth_year, now),
      initials: text(r.initials)?.slice(0, 2).toUpperCase() ?? null,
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
  /** A signed-in viewer: a member they blocked, or who blocked them, is no face (MESITA-6190). */
  viewerId: string | null = null,
): Promise<Map<string, PlaceLikes> | null> {
  const ids = [...new Set(placeIds)];
  if (ids.length === 0) return new Map();
  try {
    const reads = await Promise.all(chunked(ids, LIKERS_CALL_MAX).map((some) =>
      admin.rpc("place_recent_likers", {
        p_place_ids: some,
        p_limit: LIKE_FACES,
        ...(viewerId ? { p_viewer: viewerId } : {}),
      })
    ));
    return likesByPlace(reads.flatMap(({ data, error }) => {
      if (error) throw new Error(error.message);
      return (data ?? []) as LikerRow[];
    }));
  } catch (err) {
    console.error(JSON.stringify({
      fn: "consumer-catalog-list",
      event: "likes_read_failed",
      ...log,
      message: errorMessage(err),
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
