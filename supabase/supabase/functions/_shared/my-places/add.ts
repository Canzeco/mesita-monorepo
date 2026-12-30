// Adding a place to the guest's own places (consumer-my-place-add,
// MESITA-8062, MESITA-8189): a MESITA PARTNER can be added, a place that
// accepts prepayments now. Whether it does is the Offers page's own answer
// (vouchersOnSale, through voucherOffer), never a copy of it.
//
// EVERYTHING THAT CAN REFUSE IS ASKED BEFORE THE ONE WRITE, so a refusal wrote
// nothing. Asking again is always safe: a card already there answers "already".
//
// A place already the guest's own always answers 200, also when it accepts no
// prepayments: the credits they hold there are still theirs.

import { json } from "../core/http.ts";
import { COMMERCE_ENDED_GUEST } from "../business/commerce-accounts.ts";

export type AddSource = "scan" | "link";
/** What happened to the card. */
export type CardResult = "added" | "already" | "off";
export type AddPlace = { place_id: string; name: string | null; photo_url: string | null };

export type AddDeps = {
  /** Null for no such place. Throws when it cannot be read, as every read here does. */
  readPlace: () => Promise<AddPlace | null>;
  /** Whether the place accepts prepayments now. */
  acceptsPrepayments: () => Promise<boolean>;
  /** Whether the place is already one of the guest's own (guest_own_places). */
  isOwn: () => Promise<boolean>;
  /** Whether the place's last Partner account ended. */
  commerceEnded: () => Promise<boolean>;
  /** Pins the card. True when it is new. */
  pin: () => Promise<boolean>;
};

export type AddLog = { outcome: string; credits_card?: CardResult };

/** The door's answer and its log line. A read that fails throws, before the write. */
export async function addMyPlace(deps: AddDeps): Promise<{ res: Response; log: AddLog }> {
  const refuse = (outcome: string, res: Response) => ({ res, log: { outcome } });

  const place = await deps.readPlace();
  if (!place) return refuse("place_not_found", json({ ok: false, code: "place_not_found", error: "That place isn't here" }, 404));

  const done = (credits_card: CardResult) => {
    const outcome = credits_card === "added" ? "added" : "already";
    // visits_card: Rewards is gone; older apps still read the field.
    return { res: json({ ok: true, outcome, place, credits_card, visits_card: "off" }), log: { outcome, credits_card } };
  };

  if (await deps.acceptsPrepayments()) return done(await deps.pin() ? "added" : "already");
  if (await deps.isOwn()) return done("off");
  if (await deps.commerceEnded()) return refuse("commerce_account_terminated", json(COMMERCE_ENDED_GUEST, 409));
  return refuse("place_has_no_card", json({ ok: false, code: "place_has_no_card", error: "This place doesn't accept prepayments right now" }, 409));
}
