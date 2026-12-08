# Me › Referrals

The whole program lives in the phone app, the only guest app since MESITA-6289. Me carries a **Referrals** row (HandCoins icon, "Earn 30% commission") across both columns, right after the pair that holds Instagram; it shows always, flag on or off. The row opens `/me/partners` (the route keeps its old name: Stripe's onboarding returns to it); the screen's header says Referrals. The name stays English in every language, like Premier (`assets/i18n/glossary.json`); a sentence names the code in the reader's language ("Referral code", "Código de referido", "Código de indicação"). There is no other referral site: [partners.mesita.ai](http://partners.mesita.ai) answered nothing once the web guest app was deleted, and removing the domain is MESITA-6281.

The screen's panels follow the guest:

- **No code yet:** Deal (10% | 30%, a worked example at Max's list price), How it works (generate your code, share it, connect Stripe), Your code (one Generate button), Payouts, then Activity once the guest is a referrer.
- **Has a code, or left:** Your code, Payouts, Activity, then Deal and How it works.
- **Program off** (`genesis_partners`, or a 404 `not_available` mid-session): Deal, with its Opening soon pill, and How it works only.

**Your code.** Nothing offers Generate until `consumer-partner-get` answers. A drawn code shows grouped XXXX-XXXX with Copy, Share (the phone's share sheet, text only) and "Valid until", which is hidden while the code is in its renewal grace. An expired or turned-off code says so and offers Generate again. A guest who left reads that they left, with no button. Each refusal reads in the app's own words.

**Payouts.** The Stripe status (Not started, Setting up, Ready) and Connect Stripe or Continue on Stripe, opened in an in-app browser that returns to `/me/partners`. While commissions wait and Stripe is not ready, one line says how much waits, one sum per currency.

**Activity.** It shows only once the guest is a referrer (the lists answer 403 `not_partner` before that). It holds the commission kept per currency, then every purchase that used the code. With none, one sentence. Beneath that, the transfers to Stripe and a button into Stripe's Express dashboard, once there is something to show. In Stripe test mode it says so.

Copy is the `mePartners` keys in en, es-MX and pt-BR (`apps/mobile-consumer/src/lib/i18n/locales/`); the checkout's code field is `upgrade.partnerCode`.
