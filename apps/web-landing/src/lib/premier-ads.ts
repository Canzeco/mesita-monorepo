import { invokeEF } from "@/lib/api/_invoke";
import { browserSupabase } from "@/lib/supabase/browser";

// PREMIER AD COUNTS, AS THE OLD GUEST WEB SENT THEM (MESITA-6436): an ad
// slot shown or opened reports once per tab to consumer-premier-ad-record,
// which the anonymous gate keeps OPEN and the server counts once per
// viewer, place and kind per day. No other tracking leaves the web.

const KEY = "mesita.premier-ad.v1";

/** Marks this page load already reported; holds when sessionStorage is blocked or full. */
const reported = new Set<string>();

/** True the first time this tab reports this place and kind (MESITA-4460). */
export function rememberAd(
  seen: string[],
  placeId: string,
  kind: "impression" | "tap",
): string[] | null {
  const mark = `${kind}:${placeId}`;
  if (seen.includes(mark)) return null;
  return [...seen, mark].slice(-200);
}

/** Reports one ad shown or opened. A repeat in this tab does not leave. */
export function notePremierAd(
  placeId: string,
  kind: "impression" | "tap",
): void {
  if (typeof window === "undefined" || !placeId) return;
  if (reported.has(`${kind}:${placeId}`)) return;
  let seen: string[] = [];
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) || "[]");
    seen = Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    seen = [];
  }
  const next = rememberAd(seen, placeId, kind);
  if (!next) return;
  reported.add(`${kind}:${placeId}`);
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* a blocked or full store still reports this once: the module Set holds the mark */
  }
  void invokeEF(browserSupabase(), "consumer-premier-ad-record", {
    place_id: placeId,
    kind,
  }).catch(() => {});
}
