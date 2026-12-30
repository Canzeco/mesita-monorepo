// The guest's card as the page draws it (MESITA-7731): one `state` worked out
// here, so a page works nothing out itself (none is left, MESITA-8195).
//
// What a guest holds stays theirs. A full card is shown, with its QR, under
// every switch, because it is owed; a card with some visits stays visible with
// its count while the place's card is off or Rewards is, with no QR, because
// it cannot be scanned.

import { rewardsOffRefusal, type RewardsGate } from "./gate.ts";
import { json } from "../core/http.ts";
import { walletsConfigured } from "./pass-config.ts";
import { type MembershipRow, memberView, poweredBy, type RewardPlace, type RewardSettings } from "./rewards.ts";

/**
 * preview    not a member: the card to get
 * active     the running card, with its QR
 * full       owed, with its QR
 * left       the guest left it part-filled and can get it back
 * left_full  the guest left it full: owed, with its QR
 * place_off  the place's card is off: kept, no QR
 * paused     Rewards is off at this place: kept, no QR
 */
export type CardState = "preview" | "active" | "full" | "left" | "left_full" | "place_off" | "paused";

/** Null when there is no card to show this person. Pure. */
export function cardState(on: { rewards: boolean; place: boolean }, m: Pick<MembershipRow, "left_at" | "full_at"> | null): CardState | null {
  if (m && m.full_at !== null) return m.left_at !== null ? "left_full" : "full";
  if (m && m.left_at === null) return !on.rewards ? "paused" : !on.place ? "place_off" : "active";
  if (!on.rewards || !on.place) return null;
  return m ? "left" : "preview";
}

/** The states whose card shows its QR, on the page and in a wallet. */
export const WITH_QR: readonly CardState[] = ["active", "full", "left_full"];

/** consumer-reward-card-get's answer. `secret` is asked only when a QR is shown,
 *  so the preview and the kept cards work while the key is not set. `picture`
 *  is the drawn card's address, or null until it is ready. `stampsOnly`
 *  (MESITA-7772, the phone's loyalty card) is the same answer with no QR and
 *  no picture: neither the key nor the picture is asked, so it never answers
 *  not_ready. */
export async function guestCard(
  gate: RewardsGate,
  place: RewardPlace | null,
  settings: RewardSettings,
  m: MembershipRow | null,
  secret: () => string | Response,
  picture: (state: { filled: number; total: number }) => Promise<string | null>,
  stampsOnly = false,
  wallets: () => { apple: boolean; google: boolean } = walletsConfigured,
): Promise<Response> {
  const state = place && cardState({ rewards: gate.on, place: settings.enabled && place.open }, m);
  if (!place || !state) {
    return gate.on ? json({ ok: false, code: "no_card", error: "This place has no card right now." }, 404) : rewardsOffRefusal();
  }
  const key = !stampsOnly && WITH_QR.includes(state) ? secret() : null;
  if (key instanceof Response) return key;
  const [member, drawn] = await Promise.all([
    m ? memberView(key, m) : null,
    stampsOnly ? null : picture({ filled: m?.visits ?? 0, total: m?.visits_to_fill ?? settings.visits_to_fill }),
  ]);
  return json({
    ok: true,
    state,
    can_rejoin: state === "left" || (state === "left_full" && gate.on),
    place: { id: place.id, name: place.name, slug: place.slug, photo: place.photo },
    card: { enabled: settings.enabled, visits_to_fill: settings.visits_to_fill, reward_line: settings.reward_line, powered_by: poweredBy(place, gate.premierOn) },
    picture: drawn,
    member,
    // Which wallets a card can go in now: the page shows a button only for these.
    wallets: wallets(),
  });
}
