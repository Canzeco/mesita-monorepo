# Me › Referrals

**Closed today** (MESITA-7215, [Referrals](README.md)): Me shows no card and `/me/partners` goes to Me. This page is how it works when Referrals is open.

Me › Referrals is the referrer's whole side of the program, and it lives only in the phone app. It is one page in four steps, a menu at its top: **How it works · Setup · Redeemed · Payouts** (Pato, 2026-12-16, MESITA-7142; it replaces the one page with no tabs of MESITA-6740). There is no other referral site.

Me carries a pink **Referrals** card under its grid ("Earn 50%"; see [Me](../consumers/me.md)). The card opens `/me/partners`, which is also where Stripe's bank form returns; the screen's header says Referrals. The name stays English in every language, like Premier (`assets/i18n/glossary.json`); a sentence names the code in the reader's language ("Referral code", "Código de referido", "Código de indicação").

A link straight into `/me/partners` (the bank form's return, a notification) lands with Me under it: the Me tab's stack is anchored on Me, so Back returns to Me.

## The four steps

The menu is the tabs Tickets has (`components/page-tabs.tsx`). The page opens on How it works until the guest has a code, then on Redeemed. Every step pulls to refresh (the standing, the purchases and the payouts read again). In Stripe test mode a banner above says so. While the standing loads, the body is a skeleton with no menu, so it never opens on one step and jumps to another.

- **How it works.** Three numbered lines: make your code, share it with a restaurant, earn 50% of what it pays. Then **What you earn**: for adding a place and for Premier, one year, what the place pays with a code and what the referrer earns. The amounts are the server's, worked out from the live prices (`earns` on `consumer-partner-get`); if they cannot be read the table is left out, never guessed. Then "Works best for influencers." (Pato kept the name Referrals and asked for that line instead of a rename.) The button goes to Setup.
- **Setup.** Two cards:
  - **Your code** (To do, Active, Ended, Turned off). With no live code the guest types their own: 3 to 6 letters, the field keeps letters only, in capitals, at most 6. 350 ms after the last letter it asks the server whether the code is free and says "PATO is free" or "That code is taken. Try another."; Create my code makes it ([The code](code.md)). A live code shows with Copy, Share (the phone's share sheet: one line with the code and its link, `https://mesita.ai/r/<CODE>`) and "Valid until", hidden while the code is in its renewal grace. An ended code says so above the field. Each refusal reads in the app's own words.
  - **Bank account.** While bank payouts are closed (`payouts_open` false) the card has no button. It says: "We keep your commissions for you. We'll pay them to your bank account once bank payouts open." No date is promised. Open, it has a chip (Not added, Ready, or Needs a check when Stripe cannot pay the account) and one button, **Add bank account**, or **Change account** once one was added. There is no Remove. The button opens Stripe's form in an in-app browser that returns to `/me/partners`; when it closes, the bank account and the standing are read again. A guest with no email is asked for one on the card ([The bank account](bank-account.md)).
- **Redeemed.** One [Referral ticket](#the-referral-ticket) for each purchase that used the code, newest first, in the rows Tickets draws: the place, what it bought and the day, what the referrer earns and where it stands. **On the way** holds what has not reached their bank, **Finished** the paid and the refunded. Empty, it offers Share my code, or Get your code to a guest with none.
- **Payouts.**
  - **Summary**, per currency, the empty lines left out: Clearing, On hold, Needs bank account, Ready to pay, We're fixing it, On its way, Paid, and Comes off your next payout. While bank payouts are closed, Needs bank account and Ready to pay read as one line, **Kept for you**, and a sentence above says when they are paid.
  - **Payouts to your bank**, each with its date, amount and state (On its way, Paid, Didn't arrive, We're fixing it). The list is hidden while bank payouts are closed and nothing was ever sent.

Every amount and every sum comes from the server; the phone adds nothing up.

## The Referral ticket

A ticket like every other (`/tickets/referral?id=<commission>`): the [progress bar](../tickets/ticket-steps.md), the card with what the referrer earns, the facts and what happened. It is created when a place's checkout with the guest's code is paid, and it is the commission's own row: nothing new is stored, and it is listed in Redeemed, not in Tickets. The drawing is [diagrams/referral-ticket.mmd](../../diagrams/referral-ticket.mmd).

| The commission ([states](commission.md#where-a-commission-stands)) | The bar stands on | What it says |
| --- | --- | --- |
| Clearing | Place paid | The place paid. The money is clearing. |
| Needs bank account | Cleared | Add your bank account to be paid. |
| Ready to pay | Cleared | Ready. We send it to your bank next. |
| either one, bank payouts closed (Kept for you) | Cleared | It's yours. We pay it once bank payouts open. |
| On hold | Cleared, said as On hold | The payer disputed the charge. |
| On its way | Payout, said as On its way | We sent it to your bank. |
| We're fixing it | Payout, said so | The payout failed. |
| Paid | Payout | It reached your bank, with its time. |
| No commission | ends at Cleared | The payment was refunded, so it earns nothing. |

Its facts are what was bought, what the place paid, the code, what a refund took back (only when something was) and what the referrer earns. It never names who paid. It asks nothing of the guest: staff send the payout.

**Program off** (`genesis_partners`, or a 404 `not_available` on the standing, a list or a tap): there is no menu; How it works, then the code and bank cards say what they will hold, with the Opening soon pill and no button. **Left:** Setup says "You've left Referrals" over the bank account, and Redeemed and Payouts stay, because what a referrer earned stays owed. **Read failed:** "Couldn't load" and Try again.

## Code

`apps/mobile/shared/src/features/settings/`: `partners.ts` (the reads, `typedCode`, `checkCodeFree`, `moneyLines`, `stateKey`), `bank-account.ts` (`startBankForm` and the return from Stripe's form), `referral-ticket.ts` (the ticket's status, bar and words), the shared `components/bank-account-card.tsx`, and `screens/`: `partners-screen.tsx` (`PartnersScreen` owns the reads, `PartnersView` draws the menu and the steps), `partners-how.tsx`, `partners-setup.tsx` (`CodeCard`), `partners-redeemed.tsx`, `partners-payouts.tsx` and `referral-screen.tsx`. Copy is the `mePartners` keys in en, es-MX and pt-BR (`apps/mobile/shared/src/lib/i18n/locales/`); the checkout's code field is `upgrade.partnerCode`.
