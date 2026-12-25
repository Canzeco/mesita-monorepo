// Supabase Edge Function — consumer-reward-card-get
//
// MESITA-7703: one place's Rewards card, as rewards.mesita.ai draws it. With
// no session it is the place's card to join; signed in, `member` is the
// guest's own card with its one QR.
//
// Body: { place_id: uuid, stamps_only?: true }
//   stamps_only (MESITA-7772, the phone's loyalty card): the same answer with
//   no QR and no picture. `picture`, `member.code` and `member.url` are null,
//   nothing is drawn and the key is not asked, so it never answers not_ready.
// Response: { ok: true,
//             state: preview | active | full | left | left_full | place_off | paused,
//             can_rejoin, place: { id, name, slug, photo },
//             card: { enabled, visits_to_fill, reward_line, powered_by },
//             member: { visits, visits_to_fill, cycle, full, joined_at, code, url } | null }
//             picture: the drawn card's address, or null until it is ready
//             wallets: { apple, google }: whether that wallet's secrets are set
//   code and url are null in a state with no QR (guest-card.ts)
//   404 not_available (Rewards is off here) | no_card (no such place, or its
//   card is off); a guest holding a card still sees it
//   503 try_again | not_ready

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readRewardsGate, requireCardSecret, rewardsOffRefusal, tryAgainRefusal } from "../_shared/rewards/gate.ts";
import { cardPicture, pictureDeps } from "../_shared/rewards/card-picture-store.ts";
import { guestCard } from "../_shared/rewards/guest-card.ts";
import { readMembership, readRewardPlace, readRewardSettings } from "../_shared/rewards/rewards.ts";

serveJson("consumer-reward-card-get", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await readRewardsGate(admin, placeId);
  if (!gate) return tryAgainRefusal();
  if (!gate.on && !user) return rewardsOffRefusal();
  const stampsOnly = bodyRes.body.stamps_only === true;

  try {
    const [place, settings, row] = await Promise.all([
      readRewardPlace(admin, placeId),
      readRewardSettings(admin, placeId),
      user ? readMembership(admin, { placeId, consumerId: user.id }) : null,
    ]);
    return await guestCard(gate, place, settings, row, () => requireCardSecret("consumer-reward-card-get"), (state) =>
      cardPicture(pictureDeps("consumer-reward-card-get", env, admin), { place_id: placeId, photo_url: place?.photo ?? null, layout: "apple", ...state }), stampsOnly);
  } catch (err) {
    return failWithRequestId("consumer-reward-card-get", "Couldn't load the card. Try again.", err);
  }
});
