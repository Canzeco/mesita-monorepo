# Mesita Go: vouchers

**State: approved, not built.** Second door, after email works. Read [Mesita Go](mesita-go.md) first.

Pato, 2026-12-30: "maybe instead of saying first download the app, enable me to prepay there fast. vouchers is for google or other thing too". So: **pay first, claim after, with no app and no account.** The link may sit on Google, Instagram, a place's website or a QR code.

## The screens

1. **Pick one voucher,** Small or Medium: what you pay, what you get now and what the bonus adds later, from the server's prices. One line each: it is spent only at this place, it never expires, when the bonus arrives. A second voucher is a second purchase. Big stays in the app.
2. **Stripe's page,** with Apple Pay, Google Pay or a card. Stripe asks for the email. No code comes before paying.
3. **"Your credit is ready",** with the email in large type and "Change". The credit can be claimed right there.
4. **Claimed.** The balance, the place, how to pay with it, and "Open my credit", which opens app.mesita.ai. Mesita Wallet is offered below it, naming how to sign in.

Prepay on mesita.ai opens this door through `appBuyHref`, only once it is open. A place that sells no vouchers in Go keeps the app's link.

## Whose credit it is

- **It belongs to whoever holds the purchase's link and signs in,** with any sign-in. The email is where the link goes, never proof by itself. The default is a code to that same email, which opens the inbox and claims in one step.
- **Spending needs the claim.** Unclaimed credit never expires.
- **An email that already has an account:** Go never says so and never adds credit to an account nobody signed in to.

## A mistyped or lost email

- "Change" works up to three times. Each change makes a new key and the old link stops working.
- "Lost your link?" sends the same key again, only to the address on file. The answer and its timing never tell whether a purchase exists.
- Only the browser that paid sees the full address.
- If the browser and the inbox are both lost, staff find the purchase. Its facts are a search, not proof, since the place sees them too. Admin writes to the address on file, waits 48 hours for an objection, and issues a new link with Pato's yes, logged, only while nobody has claimed it. If a stranger claimed it, the case goes to staff.
- A bounced email and every paid voucher unclaimed after 7 days show in Admin. A failed email is tried up to 8 times in a day.
- A claim erases the address; a restricted copy stays 180 days for staff.

## Refunds and disputes before a claim

- A refund the place makes in its Stripe cancels the credit, bonus included, and the link says so. Mesita makes no refund itself.
- An open dispute blocks the claim. Won, it opens again. Lost, the credit is cancelled. After a claim, today's rules apply.
- A place whose account ended: the claim becomes a refund in money, or says the place is closed and goes to staff.

## Stolen cards

The place carries a lost dispute, so the door opens at a short list of places of its own (`web_places` belongs to [another door](../vouchers/buy-on-the-web.md), and is not used). The walls: BotID and limits on starts, the bank's check whenever the bank can do one, a daily limit of sales and money for the place and for the door, and Stripe read again at the claim. The bank's early warnings stop new sales at that place. The door closes itself and alerts past its limit of disputes. Only Go's server may call the start. The numbers are in MESITA-8182.

## The server

It is Quick Checkout brought back (built in MESITA-8110, removed unused in MESITA-8147 and MESITA-8150): one purchase row with no owner, a secret link per purchase, and one settle step used by the webhook, the cron, the return page and the claim. It is ported by hand from git with a new migration and reviewed again, since main no longer has parts it used. Its pages are `/v/<key>` and `/v/ready`. Where the sale came from (mesita, google, instagram, website, qr, other) is stored and shown to Admin and the place; it is a hint, never trusted for money.

## Order of work

1. The server, closed.
2. The pages, and Admin's reissue.
3. "Continue with email" in the apps, live before the door opens.

## Checks

Paid with the tab closed is credited once. Webhook and return page in any order. A double tap. A changed price. The door closed in the middle still settles. Two claims at once, one wins. A refund and a dispute before the claim. A changed email kills the old key. A reissue is refused once claimed. A lost-link request never kills a key. A start without Go's secret is refused. No sender, no sale.
