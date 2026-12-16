# Me › Referrals

Me › Referrals is the referrer's whole side of the program, and it lives only in the phone app. It is one page with no tabs: one line on how it works, the code, and, only once there is money, the bank account and what was earned. There is no other referral site.

Me carries a pink **Referrals** card under its grid ("Earn 50%"; see [Me](../consumers/me.md)). The card opens `/me/partners`, which is also where Stripe's bank form returns; the screen's header says Referrals. The name stays English in every language, like Premier (`assets/i18n/glossary.json`); a sentence names the code in the reader's language ("Referral code", "Código de referido", "Código de indicação").

A link straight into `/me/partners` (the bank form's return, a notification) lands with Me under it: the Me tab's stack is anchored on Me, so Back returns to Me.

## One page

Top to bottom, one scroll that pulls to refresh (the standing, the purchases and the payouts read again). In Stripe test mode a banner above it says so. While the standing loads, the body is a skeleton.

- **How it works**, one small line: share your code; a place that uses it pays 20% less to create its page and on its first Premier purchase, and you earn 50% of what they pay. It ends "Works best for influencers." (Pato kept the name Referrals and asked for that line instead of a rename.)
- **Your code** (To do, Active, Ended, Turned off). With no live code the guest types their own: 3 to 6 letters, the field keeps letters only, in capitals, at most 6. 350 ms after the last letter it asks the server whether the code is free and says "PATO is free" or "That code is taken. Try another."; Create my code makes it ([The code](code.md)). A live code shows with Copy, Share (the phone's share sheet: one line with the code and its link, `https://mesita.ai/r/<CODE>`) and "Valid until", hidden while the code is in its renewal grace. An ended code says so above the field. Each refusal reads in the app's own words.
- **Bank account**, only once a place paid with the code or once a bank account was added.
  - **While bank payouts are closed** (`payouts_open` false) the card has no button. It says: "We keep your commissions for you. We'll pay them to your bank account once bank payouts open." No date is promised.
  - **Open:** a chip (Not added, Ready, or Needs a check when Stripe cannot pay the account) and one button, **Add bank account**, or **Change account** once one was added. There is no Remove. The button opens Stripe's form in an in-app browser that returns to `/me/partners`; when it closes, the bank account and the standing are read again. A guest with no email is asked for one on the card ([The bank account](bank-account.md)).
- **What you earned**, only once a place paid with the code. Every amount and every sum comes from the server; the phone adds nothing up.
  - **The summary**, per currency, the empty lines left out: Clearing, On hold, Needs bank account, Ready to pay, We're fixing it, On its way, Paid, and Comes off your next payout. While bank payouts are closed, Needs bank account and Ready to pay read as one line, **Kept for you**.
  - **Purchases with your code**, each with what the referrer keeps and the same state words.
  - **Payouts to your bank**, each with its date, amount and state (On its way, Paid, Didn't arrive, We're fixing it). The list is hidden while bank payouts are closed and nothing was ever sent.

**Program off** (`genesis_partners`, or a 404 `not_available` on the standing, a list or a tap): the code and bank cards say what they will hold, with the Opening soon pill and no button. **Left:** one card, "You've left Referrals", and below it the bank account and what was earned, because what a referrer earned stays owed. **Read failed:** "Couldn't load" and Try again.

## Code

`apps/mobile/shared/src/features/settings/`: `partners.ts` (the reads, `typedCode`, `checkCodeFree`, `moneyLines`, `stateKey`), `bank-account.ts` (`startBankForm` and the return from Stripe's form) and `screens/partners-screen.tsx` (`PartnersScreen` owns the reads, `PartnersView` draws the one page from `partners-setup.tsx`'s cards, `CodeCard` and, while the program is off, its bank card, with `partners-payouts.tsx` and the shared `components/bank-account-card.tsx`). Copy is the `mePartners` keys in en, es-MX and pt-BR (`apps/mobile/shared/src/lib/i18n/locales/`); the checkout's code field is `upgrade.partnerCode`.
