# Me › Referrals

Me › Referrals is the referrer's whole side of the program, and it lives only in the phone app. Since MESITA-6740 (Pato, 2026-12-11: the three tabs were "too much, no one will onboard") it is one page with no tabs: one line on how it works, the code, and, only once there is money, Stripe and the payouts. There is no other referral site.

Me carries a pink **Referrals** card under its grid ("Earn 50%"; see [Me](../consumers/me.md)). The card opens `/me/partners`, which is also where Stripe's onboarding returns; the screen's header says Referrals. The name stays English in every language, like Premier (`assets/i18n/glossary.json`); a sentence names the code in the reader's language ("Referral code", "Código de referido", "Código de indicação").

A link straight into `/me/partners` (Stripe's return, a notification) lands with Me under it: the Me tab's stack is anchored on Me, so Back returns to Me.

## One page

Top to bottom, one scroll that pulls to refresh (the standing, the purchases and the payouts read again). In Stripe test mode a banner above it says so. While the standing loads, the body is a skeleton.

- **How it works**, one small line: share your code; a place that uses it pays 20% less to create its page and on its first Premier purchase, and you earn 50% of the Premier part. It ends "Works best for influencers." (Pato kept the name Referrals and asked for that line instead of a rename.)
- **Your code** (To do, Active, Ended, Turned off). With no live code the guest types their own: 3 to 6 letters, the field keeps letters only, in capitals, at most 6. 350 ms after the last letter it asks the server whether the code is free and says "PATO is free" or "That code is taken. Try another."; Create my code makes it ([The code](code.md)). A live code shows with Copy, Share (the phone's share sheet: one line with the code and its link, `https://mesita.ai/r/<CODE>`) and "Valid until", hidden while the code is in its renewal grace. An ended code says so above the field. Each refusal reads in the app's own words.
- **Get paid with Stripe**, only once a place paid with the code or once Stripe's setup started. It says what Stripe asks for (a legal name, a website or social profile, a bank account; later perhaps a birth date, home address and RFC; "Mesita never stores your bank details"), "Connect Stripe to receive {amount}" while commissions wait, and Connect Stripe or Continue on Stripe, which opens Stripe's page in an in-app browser that returns to `/me/partners`.
- **What you earned**, only once a place paid with the code: the summary per currency (Earned; Waiting for Stripe, On its way or Unpaid; Moved to Stripe; Refunds took back and Kept for money owed when above zero), the purchases with your code with each commission's state, and the payouts to your Stripe with Open Stripe dashboard.

**Program off** (`genesis_partners`, or a 404 `not_available` on the standing, a list or a tap): the code and Stripe cards say what they will hold, with the Opening soon pill and no button. **Left:** one card, "You've left Referrals". **Read failed:** "Couldn't load" and Try again.

## Code

`apps/mobile/src/features/settings/`: `partners.ts` (the reads, `typedCode`, `checkCodeFree`, `summaryRows`) and `screens/partners-screen.tsx` (`PartnersScreen` owns the reads, `PartnersView` draws the one page from `partners-setup.tsx`'s cards and `partners-payouts.tsx`). Copy is the `mePartners` keys in en, es-MX and pt-BR (`apps/mobile/src/lib/i18n/locales/`); the checkout's code field is `upgrade.partnerCode`.
