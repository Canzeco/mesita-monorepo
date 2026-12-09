# Me › Referrals

The whole program lives in the phone app, the only guest app since MESITA-6289. Me carries a **Referrals** row (HandCoins icon, "Earn 30% commission") across both columns, right after the pair that holds Instagram; it shows always, flag on or off. The row opens `/me/partners` (the route keeps its old name: Stripe's onboarding returns to it); the screen's header says Referrals. The name stays English in every language, like Premier (`assets/i18n/glossary.json`); a sentence names the code in the reader's language ("Referral code", "Código de referido", "Código de indicação"). There is no other referral site: [partners.mesita.ai](http://partners.mesita.ai) answered nothing once the web guest app was deleted, and the domain was removed from Vercel on 2026-12-08 (MESITA-6281; the DNS record is left for Pato).

A link straight into `/me/partners` (Stripe's return, a notification) lands with Me under it: the Me tab's stack is anchored on Me (MESITA-6519), so Back returns to Me. Before, Referrals replaced Me with no way back.

## Three tabs that never move

Under the header sits a top menu of three tabs, always in this order, in every state: **Explanation · Setup · Payouts** (es-MX Explicación · Configurar · Pagos; pt-BR Explicação · Configurar · Pagamentos). Only what a tab holds follows the guest. Each tab is its own scroll and each pulls to refresh, which reads the standing, the purchases and the payouts again. The three stay mounted, so a tap in progress survives a tab switch. In Stripe test mode a banner above the tabs says so on every tab.

**Which tab opens.** While the standing loads, no tab is selected and the body is a skeleton. The first answer that is on picks the tab once; after that only the guest's taps move it.

- Program off, or the read failed: Explanation.
- The guest left the program: Setup.
- A live code and Stripe ready: Payouts.
- A referrer, or any code (live, expired, turned off): Setup.
- Anyone else: Explanation.

**Program off** (`genesis_partners`, or a 404 `not_available` on the standing, a list or a tap): every tab shows its Opening soon state, with nothing to tap. No list is read while the program is off.

## Explanation

What the program is, the same for everyone.

Made clearer in MESITA-6510 (Pato: "make this clearer"), top to bottom:

- **Deal**, on the page, not in a card: a big "Earn **30%**" (the 30% in Mesita pink-600) and one line: bring restaurants with your code; they pay 10% less and you get 30% of what they pay. Opening soon pill above it while off; "Couldn't check" and Try again when the read failed.
- **Example**, a receipt at Max's list price: Max plan US$999.00, Your code: 10% off −US$99.90, The place pays US$899.10, then a pink band "You earn 30%" US$269.73.
- **How it works**, numbered as Setup numbers its cards, the lead words bold: ① **Get your code** in Setup. ② **Connect Stripe** so Mesita can pay you. ③ **Share your code** with restaurants; they type it each time they pay.
- **What pays you 30%:** check marks for Adding a place, Buying Pro or Max, Upgrading to Max, Renewals with your code; a grey cross for "Vouchers and bills don't count".
- **Good to know:** the place types the code at each payment, renewals included; a refund takes the commission back; the 30% goes to Stripe and Stripe sends it to the bank.
- **Set up my code**, a button to Setup, last: only when the program is on, the guest has not left and has no live code.

## Setup

Two numbered cards, each with its status. Either can be done first.

- **① Your code** (To do, Active, Ended, Turned off). One Generate button; the drawn code then shows grouped XXXX-XXXX with Copy, Share (the phone's share sheet: one line with the code and its link, `https://mesita.ai/r/<CODE>`, MESITA-6283; see [Code](code.md)) and "Valid until", which is hidden while the code is in its renewal grace. An expired or turned-off code says so and offers Generate again. Each refusal reads in the app's own words. A new code reaches the other tabs at once.
- **② Stripe account** (Not started, Setting up, Ready). The card says what Stripe asks before the guest leaves: a legal name, a website or social profile, a bank account (CLABE); later, perhaps a birth date, home address and RFC. "Mesita never stores your bank details." While commissions wait: "Connect Stripe to receive {amount}", one sum per currency. Connect Stripe or Continue on Stripe opens Stripe's page in an in-app browser that returns to `/me/partners`; the guest stays on Setup. Ready reads "Stripe is ready. Your commissions are sent there." with a See payouts button.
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
