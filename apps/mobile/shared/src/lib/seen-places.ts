import { useIsFocused } from "expo-router";
import { useEffect, type ComponentRef, type RefObject } from "react";
import { AppState, Dimensions, type View } from "react-native";
import { z } from "zod";

import { callEdge } from "@/lib/edge";

// VIEWS: A PLACE'S CARD WAS ON THE SCREEN (MESITA-7470, Pato: "how many times
// a place is saw, even if i didn't clicked the profile"). The web's twin is
// apps/web-landing/src/lib/seen-places.ts. What was seen leaves in one batch
// every ten seconds to consumer-impressions-record; a batch that fails is
// dropped and never reaches the guest.

type SeenSource = "home" | "search" | "memo" | "social";

const MESITA_PLACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The same place again inside this is the same view. */
const SAME_VIEW_MS = 30 * 60_000;
const SEND_MS = 10_000;
/** consumer-impressions-record's most per call. */
const BATCH = 50;
const DWELL_MS = 1000;

const seenAt = new Map<string, number>();
const waiting = new Map<SeenSource, Set<string>>();
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function send(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  for (const [source, ids] of waiting) {
    const all = [...ids];
    for (let i = 0; i < all.length; i += BATCH) {
      void callEdge("consumer-impressions-record", { source, place_ids: all.slice(i, i + BATCH) }, z.object({}).passthrough()).catch(() => undefined);
    }
  }
  waiting.clear();
}

/** One place card was on the screen. A Google-only card is no place yet. */
export function noteSeen(placeId: string, source: SeenSource): void {
  if (!MESITA_PLACE_ID.test(placeId)) return;
  const now = Date.now();
  if (now - (seenAt.get(placeId) ?? -Infinity) < SAME_VIEW_MS) return;
  seenAt.set(placeId, now);
  const ids = waiting.get(source) ?? new Set<string>();
  waiting.set(source, ids.add(placeId));
  timer ??= setTimeout(send, SEND_MS);
  if (!listening) {
    listening = true;
    // Leaving the app sends what is waiting.
    AppState.addEventListener("change", (state) => {
      if (state !== "active") send();
    });
  }
}

/** A list's rule for a seen card: half of it, for a second. */
export const SEEN_CARD = { itemVisiblePercentThreshold: 50, minimumViewTime: DWELL_MS };

/** The one card a screen rests on (Search's rail). */
export function useSeenPlace(placeId: string | null, source: SeenSource): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (!placeId || !focused) return;
    const id = setTimeout(() => noteSeen(placeId, source), DWELL_MS);
    return () => clearTimeout(id);
  }, [placeId, source, focused]);
}

/** A card outside a list (Memo's answers): looked at once a second until two
 *  looks in a row find half of it inside the window. */
export function useSeenCard(card: RefObject<ComponentRef<typeof View> | null>, placeId: string, source: SeenSource): void {
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    let before = false;
    const id = setInterval(() => {
      card.current?.measureInWindow((_x, y, _width, height) => {
        const shown = Math.min(y + height, Dimensions.get("window").height) - Math.max(y, 0);
        const now = height > 0 && shown >= height / 2;
        if (now && before) {
          clearInterval(id);
          noteSeen(placeId, source);
        }
        before = now;
      });
    }, DWELL_MS);
    return () => clearInterval(id);
  }, [card, placeId, source, focused]);
}
