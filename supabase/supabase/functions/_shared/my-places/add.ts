// Adding a place to the guest's own places (consumer-my-place-add,
// MESITA-8062): the credits card and the visits card in one call, whichever
// the place has.
//
// EVERYTHING THAT CAN REFUSE IS ASKED BEFORE THE FIRST WRITE: the place, both
// products, the switches, the key that signs a visits card and the guest's
// profile. So a refusal wrote nothing, with one exception: the visits card
// failing after the credits card was pinned, which answers 500 with what
// happened to each. Asking again is always safe: a card already there answers
// "already".
//
// A place already the guest's own always answers 200, also with both products
// off: the credits and the visits they hold there are still theirs.

import { json } from "../core/http.ts";
import { COMMERCE_ENDED_GUEST } from "../business/commerce-accounts.ts";

export type AddSource = "scan" | "link";
/** What happened to one card. */
export type CardResult = "added" | "already" | "off" | "not_ready";
export type AddPlace = { place_id: string; name: string | null; photo_url: string | null };

export type AddDeps = {
  /** Null for no such place. Throws when it cannot be read, as every read here does. */
  readPlace: () => Promise<AddPlace | null>;
  /** Whether the place gives credits (Business › Payments). */
  creditsOn: () => Promise<boolean>;
  /** Whether the place gives a visits card now; null when the switches could not be read. */
  visitsOn: () => Promise<boolean | null>;
  /** Whether the guest holds the visits card already, not left. */
  isMember: () => Promise<boolean>;
  /** Whether the place is already one of the guest's own (guest_own_places). */
  isOwn: () => Promise<boolean>;
  /** Whether the place's last Merchant account ended. */
  commerceEnded: () => Promise<boolean>;
  /** Everything a visits card asks before its write: the key, or the refusal. */
  checkJoin: () => Promise<string | Response>;
  /** Pins the credits card. True when it is new. */
  pin: () => Promise<boolean>;
  /** Takes the visits card. Throws when it fails; a Response is a refusal. */
  join: (secret: string) => Promise<{ outcome: string } | Response>;
};

export type AddLog = { outcome: string; credits_card?: CardResult; visits_card?: CardResult; error?: string };

const tryAgain = () => json({ ok: false, code: "try_again", error: "Couldn't check this place. Try again." }, 503);
const codeOf = async (res: Response) => (await res.clone().json() as { code?: unknown }).code;

/** The refusal of a visits card, with what happened to each card. */
async function withCards(res: Response, cards: { credits_card: CardResult; visits_card: CardResult }): Promise<Response> {
  return json({ ...(await res.json()), ...cards }, res.status);
}

/** The door's answer and its log line. A read that fails throws, before any write. */
export async function addMyPlace(deps: AddDeps, input: { testGuest: boolean }): Promise<{ res: Response; log: AddLog }> {
  const refuse = (outcome: string, res: Response) => ({ res, log: { outcome } });

  const place = await deps.readPlace();
  if (!place) return refuse("place_not_found", json({ ok: false, code: "place_not_found", error: "That place isn't here" }, 404));
  const [credits, visitsSwitch] = await Promise.all([deps.creditsOn(), deps.visitsOn()]);
  if (visitsSwitch === null) return refuse("try_again", tryAgain());
  // The test guest holds no visits card: it would count in a place's Members.
  const visits = visitsSwitch && !input.testGuest;

  const done = (credits_card: CardResult, visits_card: CardResult) => {
    const outcome = credits_card === "added" || visits_card === "added" ? "added" : "already";
    return { res: json({ ok: true, outcome, place, credits_card, visits_card }), log: { outcome, credits_card, visits_card } };
  };

  if (!credits && !visits) {
    if (await deps.isOwn()) return done("off", "off");
    if (await deps.commerceEnded()) return refuse("commerce_account_terminated", json(COMMERCE_ENDED_GUEST, 409));
    return refuse("place_has_no_card", json({ ok: false, code: "place_has_no_card", error: "This place has no card yet" }, 409));
  }

  // What the visits card asks, before anything is written.
  let visits_card: CardResult = "off";
  let secret: string | null = null;
  if (visits) {
    if (await deps.isMember()) visits_card = "already";
    else {
      const checked = await deps.checkJoin();
      if (typeof checked === "string") secret = checked;
      else {
        const code = String(await codeOf(checked));
        // With credits too, a visits card that cannot be made yet stops nothing.
        if (code !== "not_ready" || !credits) return refuse(code, checked);
        visits_card = "not_ready";
      }
    }
  }

  const credits_card: CardResult = credits ? (await deps.pin() ? "added" : "already") : "off";
  if (secret === null) return done(credits_card, visits_card);

  try {
    const joined = await deps.join(secret);
    if (joined instanceof Response) {
      const code = String(await codeOf(joined));
      // Turned off between the check and the write.
      if (code === "no_card" && credits) return done(credits_card, "off");
      return { res: await withCards(joined, { credits_card, visits_card: "off" }), log: { outcome: code, credits_card, visits_card: "off" } };
    }
    return done(credits_card, joined.outcome === "already" ? "already" : "added");
  } catch (err) {
    return {
      res: json({ ok: false, code: "visits_card_failed", error: "Couldn't get your visits card. Try again.", retryable: true, credits_card, visits_card: "not_ready" }, 500),
      log: { outcome: "visits_card_failed", credits_card, visits_card: "not_ready", error: err instanceof Error ? err.message : String(err) },
    };
  }
}
