import { isPlaceReservePath } from "@/lib/routes/map";
import { safeNextPath } from "@/lib/auth-redirect";

// WHY THE VISITOR IS ON SIGN (MESITA-4246, design C2). Read from `next`, so
// the Sign page says it ("Sign in to book") and `signup_from` can count it.
// One classifier for both; a gift and a Pay QR keep their own lines on the
// page (it reads those first).

export type SignAction = "reserve" | "offers" | "social" | "place" | "gift" | "pay" | "plain";

export function signActionFromNext(raw: string | null | undefined): SignAction {
  const next = safeNextPath(raw);
  if (!next) return "plain";
  const path = next.split(/[?#]/)[0]!;
  if (path.startsWith("/wallet/gift/") || /[?&]gift=/.test(next)) return "gift";
  // Pay's money screens (MESITA-5443), and their /pay spellings from an old
  // link. A Loyalty Card or Send Gift under /wallet is not paying.
  if (/^\/wallet(\/pay|\/bill\/[^/]+|\/receipt\/[^/]+)?\/?$/.test(path)) return "pay";
  if (path === "/pay" || path.startsWith("/pay/")) return "pay";
  if (isPlaceReservePath(path)) return "reserve";
  // Offers is its own page since MESITA-4379; `?rewards=` on the place is
  // the address it had before.
  if (/^\/place\/[^/]+\/offers(\/[^/]+)?\/?$/.test(path)) return "offers";
  if (path.startsWith("/place/") && /[?&]rewards=/.test(next)) return "offers";
  // Only the bare place page is the like/save hand-off; Report, Upgrade and
  // Google under it are not a save (MESITA-6101).
  if (/^\/place\/[^/]+\/?$/.test(path)) return "place";
  if (path === "/home/social") return "social";
  return "plain";
}

/** The Sign headline and line for an action, in English and as their
 *  catalog keys (MESITA-5819): the page reads the keys in the sign-in
 *  language; `headline` and `title` stay the English words. */
export function signIntentFromNext(raw: string | null | undefined): {
  action: SignAction;
  headline: string;
  title: string | undefined;
  headlineKey: string;
  titleKey: string | undefined;
} {
  const action = signActionFromNext(raw);
  const words = (headline: string, title: string | undefined, key: string) => ({
    action,
    headline,
    title,
    headlineKey: `signIn.intent.${key}.headline`,
    titleKey: title ? `signIn.intent.${key}.title` : undefined,
  });
  switch (action) {
    case "reserve":
      return words("Sign in to book", "Your table is one step away.", "reserve");
    case "offers":
      return words("Sign in to buy this offer", undefined, "offers");
    case "place":
      return words("Sign in to like places", undefined, "place");
    case "social":
      return words("Sign in to see people", undefined, "social");
    // THE PROMISE, PLAIN (Pato, 2026-11-30, MESITA-5343: "'Your table is
    // waiting' is shit. just mention: Discover your next favorite place"),
    // as the phone app's HEADLINE. A quote under MESITA-5334 before.
    default:
      return words("Discover your next favorite place.", undefined, "plain");
  }
}
