# Me › Referrals

Me › Referrals is the referrer's whole side of the program, and it lives only in the phone app. Three tabs that never move, How it works · Your code · Payouts, explain the deal, get a code and Stripe ready, and show what the code earned. There is no other referral site.

Me carries a black **Referrals** card under its grid ("Earn 50%"; see [Me](../consumers/me.md)). The card opens `/me/partners`, which is also where Stripe's onboarding returns; the screen's header says Referrals. The name stays English in every language, like Premier (`assets/i18n/glossary.json`); a sentence names the code in the reader's language ("Referral code", "Código de referido", "Código de indicação").

A link straight into `/me/partners` (Stripe's return, a notification) lands with Me under it: the Me tab's stack is anchored on Me, so Back returns to Me.

## Three tabs that never move

Under the header sits a top menu of three tabs, always in this order, in every state: **How it works · Your code · Payouts** (es-MX Cómo funciona · Tu código · Pagos; pt-BR Como funciona · Seu código · Pagamentos; MESITA-6724). The code still names them explain · setup · payouts. Only what a tab holds follows the guest. Each tab is its own scroll and each pulls to refresh, which reads the standing, the purchases and the payouts again. The three stay mounted, so a tap in progress survives a tab switch. In Stripe test mode a banner above the tabs says so on every tab.

**Which tab opens.** While the standing loads, no tab is selected and the body is a skeleton. The first answer that is on picks the tab once; after that only the guest's taps move it.

- Program off, or the read failed: Explanation.
- The guest left the program: Setup.
- A live code and Stripe ready: Payouts.
- A referrer, or any code (live, expired, turned off): Setup.
- Anyone else: Explanation.

**Program off** (`genesis_partners`, or a 404 `not_available` on the standing, a list or a tap): every tab shows its Opening soon state, with nothing to tap. No list is read while the program is off.

## Explanation

What the program is, the same for everyone.

Top to bottom:

Cleaner since MESITA-6724 (Pato: "make this page cleaner and clearer"), with no pink:

- **Deal**, one black box: "Bring a restaurant to Mesita", a big "Earn 50%", and "of its first Premier purchase. The place pays 10% less with your code." The Opening soon pill sits above it while off; "Couldn't check" and Try again when the read failed.
- **Example**, three rows on a hairline card: Premier, one year US$120 · The place pays, with your code US$108 · You earn **US$54**, the last one big.
- **Steps**, one line each, numbered as Setup numbers its cards: ① **Get your code** ② **Connect Stripe** so we can pay you ③ **Share it** with restaurants.
- **Get your code**, a button to the Your code tab: only when the program is on, the guest has not left and has no live code.
- One small line, last: paid to your bank through Stripe when the place pays.

## Setup

The Your code tab (MESITA-6737): black and white, no pink, no status pills; each status is a plain word at the card's right. Either step can be done first.

- **① Your code**, a black box (To do, Active, Ended, Turned off). Before a code: "One tap makes it. Places that use it pay 10% less; you earn 50%." and a white **Get your code** button. A live code is the box's hero: "Your code", the code huge and grouped XXXX-XXXX, "Active · Valid until {date}" (the date hidden while the code is in its renewal grace), then Copy and Share side by side (Share is the phone's share sheet: one line with the code and its link, `https://mesita.ai/r/<CODE>`; see [The code](code.md)). An expired or turned-off code says so and offers Generate a new code. Each refusal reads in the app's own words. A new code reaches the other tabs at once.
- With a live code, one line under the box: a place types it on its first Premier purchase, it pays 10% less, you earn 50%.
- **② Get paid with Stripe** (Not started, Setting up). "Stripe pays you. It asks for:" and three tiles: Legal name · Website or social · Bank (CLABE). While commissions wait: "Connect Stripe to receive {amount}", one sum per currency. Connect Stripe or Continue on Stripe opens Stripe's page in an in-app browser that returns to `/me/partners`; the guest stays on the tab. Once **Ready**, the card shrinks to one row: a check, "Stripe is ready", "Your 50% is sent there." and a Payouts button.
- With a live code, two tiles last: **Places with your code** (the purchases made with it) and **Earned** (what the guest keeps, per currency, as Payouts counts it). The lists stay in Payouts.
- Until Stripe is Ready, one small footnote ends the tab: either step can go first; Mesita never stores your bank details; Stripe may later ask for your birth date, address and RFC.
- **Off:** both cards say what they will hold, with the Opening soon pill and no button.
- **Left:** one card, "You've left Referrals", replaces both.

## Payouts

The log. No sample rows, ever.

- **Your code**, one compact row with Copy and Share, whenever the guest has a live code.
- **Connect Stripe to receive {amount}** and a button to Setup, while Stripe is not Ready and something is pending (never for a guest who left).
- **Summary**, one block per currency, once the purchases are read:
  - Earned: what the guest keeps (pending and sent, net of refunds).
  - Waiting for Stripe (Stripe not Ready), On its way (Ready) or Unpaid (a guest who left): not yet moved.
  - Moved to Stripe: every payout row, whatever became of it; a dash until the payouts are read. After a refund, Earned can read below Moved.
  - Refunds took back, and Kept for money owed: each only when above zero.
- **Purchases with your code:** what was bought, the place, the day, "Place paid {amount}", the commission, and its state: Waiting for Stripe or On its way, Moved to Stripe, Reversed, Reversed still owed, No commission. (Sent, Taken back, Expired and Pending are ticket status words, which stay English in every language, so Referrals uses its own.) Newest first, as the server sends them.
- **Payouts to your Stripe:** each transfer, and Open Stripe dashboard at the foot when Stripe has one. Each of the two lists has its own Try again.
- **Empty:** with a live code, "No purchases with your code yet"; without one, "Get your code in Setup to start earning" and a button to Setup; a guest who left, "No purchases with your code" and no button. Not a referrer yet (the lists answer 403 `not_partner`): one card that says so, with the button to Setup.
- **Off:** one card listing the three things the tab will show.

## Code

`apps/mobile/src/features/settings/`: `partners.ts` (the reads, `summaryRows`, `firstTab`) and `screens/partners-screen.tsx` (`PartnersScreen` owns the reads, `PartnersView` draws them), with one file per tab. Copy is the `mePartners` keys in en, es-MX and pt-BR (`apps/mobile/src/lib/i18n/locales/`); the checkout's code field is `upgrade.partnerCode`.
