# Rewards: the doors

> Part of [Rewards](README.md).

Eight Edge Functions, three callers. Each one asks the Rewards capability first and answers 404 `not_available` while it is off, before it reads or writes anything (`_shared/core/capabilities-doors.test.ts` pins the list). The rules themselves are the database's ([The model](model.md)); a door only checks who is asking, calls one function and shapes the answer. The code is `supabase/supabase/functions/_shared/rewards/`.

## The owner: Business › Rewards

| Door | Who | What |
| --- | --- | --- |
| `business-rewards-get` | anyone on the place's team | The settings, the four numbers, the address the printed QR points at, and whether the card carries "Powered by Mesita". |
| `business-rewards-save` | everyone but a viewer | Saves the number (5, 8 or 10), the switch, the reward line and the nearby notice. |
| `business-rewards-members-list` | anyone on the place's team | The members, newest activity first, 100 a page. A member is a first name and one initial. |

A place that never saved reads as off, 5 visits, no line, notice on.

## The guest: rewards.mesita.ai

| Door | Who | What |
| --- | --- | --- |
| `consumer-reward-card-get` | anyone, signed in or not | The place's card. Signed in and a member, it also answers the guest's own card: N of M and the one QR. |
| `consumer-reward-join` | a signed-in guest | Takes the card. |
| `consumer-reward-leave` | a signed-in guest | Leaves it. The count stays, hidden. |

Joining needs a first name and a year of birth on the profile, and nothing else: never sex, never Instagram. A guest without them gets 409 `profile_needed` with the list of what is missing; the page asks, saves through `consumer-profile-update` (which holds the age floor of 14), and joins again.

A place whose card is off answers 404 `no_card`, with one exception: a member whose card is already full still sees it, because what was earned is owed.

## The staff: Mesita Service

| Door | What |
| --- | --- |
| `service-reward-scan` | The card's QR was opened. Counts today's visit, with no tap. |
| `service-reward-redeem` | Given: a full card starts again. |

The scan answers one of four outcomes, each with the card as it now stands: `counted`, `filled` (this visit filled the card), `already_today` and `full`. A guest who left answers 409 `card_left`, a card switched off 409 `card_off`. Given works while the card is off.

## The card's code

The QR on a card is `https://service.mesita.ai/card/<code>`. The code is `r1.<membership>.<epoch>.<signature>`: which card, its code epoch, and a signature only the server can make (`_shared/rewards/card-code.ts`). Nothing is stored, so the card page, the picture and a wallet pass all carry the same code, and it never expires by itself. Moving the card's `code_epoch` in SQL ends every code made before.

The key is the `REWARD_CARD_SECRET` secret, else the service-role key. It must be set before wallet passes ship: a pass keeps the code it was made with.

The Pay QR is `…/pay/<token>` on the same site, so one scanner already reads both and the two can become one code later.

The place's printed QR is another address: `https://rewards.mesita.ai/<place id>`, the place's card page. It uses the place's id, never its slug, so a printed QR outlives a rename.

## Who can scan

Anyone who holds the card's QR, the same as the Pay QR: no waiter codes, no paired phones. The one caller refused is the card's own guest while signed in (403 `own_card`).

That does not stop a guest who opens their own QR in a browser where they are not signed in. The cost is bounded by the rules, one visit a day and a full card that stops, so the most it buys is the place's reward a few days early. Closing it would need the staff's phone to prove it belongs to the place, which Mesita chose not to build for payments either.
