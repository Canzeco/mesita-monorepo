# Me › Partners

Since MESITA-6280 the whole program lives in the guest app, at `/me/partners` (Me's Partners box, "Earn 30% commission"; the bottom bar keeps its five items). The old console at [partners.mesita.ai](http://partners.mesita.ai) is deleted: every address there answered 308 to `https://mesita.ai/me/partners`, except the sign-in round trip (`/auth`, `/api`, `/og`, `/apple-icon`), and an old `/partners/*` link on [mesita.ai](http://mesita.ai) answers 308 to `/me/partners`. The parked Expo app still links to the old host; MESITA-6282 replaces its screen, and MESITA-6281 then removes the domain.

The page's panels follow the guest:

- **No code yet:** Deal (10% | 30%, a worked example), How it works (generate, share, connect Stripe), Your code (one Generate button), Payouts, then Activity once the guest is a partner.
- **Has a code, or left:** Your code, Payouts, Activity, then Deal and How it works.
- **Program off** (or a 404 `not_available` mid-session): Deal, with its Opening soon pill, and How it works only.

**Your code.** Nothing offers Generate until `consumer-partner-get` answers. A drawn code shows grouped XXXX-XXXX with Copy, Share (the phone's share sheet, text only, no link until MESITA-6283) and "Valid until", which is hidden while the code is in its renewal grace. An expired or turned-off code says so and offers Generate again. A guest who left reads that they left, with no button. Each refusal reads in the app's own words.

**Payouts.** The Stripe status (Not started, Setting up, Ready) and Connect Stripe or Continue on Stripe. It returns to `/me/partners`. While commissions wait and Stripe is not ready, one line says how much waits, one sum per currency.

**Activity.** It shows only once the guest is a partner (the lists answer 403 `not_partner` before that). It holds the commission kept per currency, then every purchase that used the code. With none, one sentence. Beneath that, the transfers to Stripe and a button into Stripe's Express dashboard, once there is something to show. In Stripe test mode it says so.
