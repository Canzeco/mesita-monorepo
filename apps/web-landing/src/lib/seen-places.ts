import { invokeEF } from "@/lib/api/_invoke";
import { isMesitaPlaceId } from "@/lib/place-route";
import { browserSupabase } from "@/lib/supabase/browser";

// VIEWS: A PLACE'S CARD WAS ON THE SCREEN (MESITA-7470, Pato: "how many times
// a place is saw, even if i didn't clicked the profile"). SeenBeacon calls
// noteSeen; what it gathered leaves in one batch every ten seconds to
// consumer-impressions-record, with no visitor id: it is a count. A batch that
// fails is dropped, never the visitor's problem. The phone's twin is
// apps/mobile/shared/src/lib/seen-places.ts.

type SeenSource = "search" | "memo";

/** The same place in this browser again inside this is the same view. */
const SAME_VIEW_MS = 30 * 60_000;
const SEND_MS = 10_000;
/** consumer-impressions-record's most per call. */
const BATCH = 50;
const KEY = "mesita.seen-places.v1";

let seenAt: Map<string, number> | null = null;
const waiting = new Map<SeenSource, Set<string>>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

/** What this browser saw in the last half hour; memory only when storage is blocked. */
function seen(): Map<string, number> {
  if (seenAt) return seenAt;
  seenAt = new Map();
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) || "{}");
    for (const [id, at] of Object.entries(raw ?? {})) if (typeof at === "number") seenAt.set(id, at);
  } catch {
    // Blocked or unreadable: this page load still counts each place once.
  }
  return seenAt;
}

function send(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  for (const [source, ids] of waiting) {
    const all = [...ids];
    for (let i = 0; i < all.length; i += BATCH) {
      void invokeEF(browserSupabase(), "consumer-impressions-record", { source, place_ids: all.slice(i, i + BATCH) }).catch(() => undefined);
    }
  }
  waiting.clear();
}

/** One place card was on the screen. Never throws. */
export function noteSeen(placeId: string, source: SeenSource): void {
  if (!isMesitaPlaceId(placeId)) return;
  const now = Date.now();
  const log = seen();
  if (now - (log.get(placeId) ?? -Infinity) < SAME_VIEW_MS) return;
  for (const [id, at] of log) if (now - at >= SAME_VIEW_MS) log.delete(id);
  log.set(placeId, now);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(log)));
  } catch {
    // Memory holds it.
  }
  const ids = waiting.get(source) ?? new Set<string>();
  waiting.set(source, ids.add(placeId));
  timer ??= setTimeout(send, SEND_MS);
  if (!listening) {
    listening = true;
    // Leaving the page sends what is waiting.
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") send();
    });
  }
}
