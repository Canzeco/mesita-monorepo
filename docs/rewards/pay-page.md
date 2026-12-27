# Rewards: credits and Pay Bill on the web

> Part of [Rewards](README.md).

The one-place web app (Pato, 2026-12-26, MESITA-8030): a guest who holds a place's visits card sees their credits at that place, and pays its bill, in the browser. There is nothing to download. It is the same site as [the guest's page](guest-page.md), and it stays one place: no Home, no Search, and nothing of another place leaves the server.

**State: built, switched off.** Two switches, both moved by a migration and both Pato's: the flag `place_web_pay` ([Feature flags](../operations/feature-flags.md)), which is the kill switch for every place, and the list of places it is on at, `app_config.web_places` (MESITA-8077). The list is empty, so it shows nowhere.

## When it shows

Three things must hold: the flag is on, the place is in the list, and Pay Bill is on at the place (`checkout_ok`, [How a bill is paid](../pay-bill/pay-is-waiter-led.md)). `consumer-pay-place-name-get` answers them as one `web_pay`; `_shared/core/web-places.ts` is the one reader of the list, and a failed read is off. The guest must also hold the place's card, because getting it is what collects the first name and the year of birth (14 and over). So it does not reach a place with no Rewards card.

- **On the card**, under the QR: "Your credits here", what is on the way, and **Pay Bill**. They load after the card, which never waits for them; a read that fails shows nothing.
- **At `/<place id>/pay`**: the Pay Bill page. A guest signed out or without the card is sent to the card.

## Paying

The steps, the words and the money are the phone's ([How a bill is paid](../pay-bill/pay-is-waiter-led.md)), through the same two doors, `consumer-pay-code-get` and `consumer-bill-answer`. The waiter sees no difference.

1. **The QR**, "Show this to your waiter". It is the Pay Bill QR, not the card's: paying never adds a visit.
2. **The bill.** Bill, tip, the **Use my credits** switch (on to start with) and You pay. Credits that cover it all pay it with one tap. Otherwise **Pay … at the table**, then **I paid**, then the waiter's I received. **Wrong amount**, **Not my bill** and **Cancel ticket** are here; the last two ask once more.
3. **Paid**, with how it was paid; or why it ended, and **Show a new QR**.

Differences from the phone:

- **No card through Mesita.** Only credits and the table. There is also no buying credits, no bid, no gift and no reservation here.
- **No live channel.** The page reads every 5 seconds with a bill open, which also tells the waiter's side the guest is there, and every 3 while the QR waits, for ten minutes; then it offers a new QR. While the waiter types it says so, without the amount.
- **A bill of another place is not shown**: that bill is on the guest's phone app.

## What keeps the money right

- An answer carries the version and the credits choice on screen. `/api/pay/answer` refuses one without them and passes nothing else on: no card, no tender.
- When an answer gets no reply, the page hides the amount and the buttons and says "Don't pay again", until a read says what the bill is. Two failed reads in a row hide the amount too.
- A page put away says so (`away`), so a locked phone does not end the checkout ([Live screens and silence](../pay-bill/live-screens.md)).
- The flag and the list stop new QRs only. A bill already open is read and answered to its end.

## Switching a place on or off

A migration adds the place's id to `app_config.web_places`, or takes it out; the next request reads it. An id of a place that does not exist is harmless, so the migration runs the same in CI. A migration takes a merge, so it is not the fast stop: to stop a place at once, Mesita turns its Pay Bill off, which stops the phone there too.

The rules are pinned in `apps/web-rewards/src/lib/pay.test.ts`.
