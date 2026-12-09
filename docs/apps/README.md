# Apps

The apps Mesita ships, one page or a few per app: the phone app (`apps/mobile`, A2), the only guest app that signs in, which also carries a Business side; the admin console (`apps/web-admin`, B); the Business console (`apps/web-business`, B2); the landing and, after wave J, the browse-only guest web (`apps/web-landing`, C, one project for `mesita.ai` and `landing.mesita.ai`); and the waiter's page (`apps/web-service`, Mesita Service).

- **The web guest app is deleted** (MESITA-6289, 2026-12-07). `apps/mobile` is the only guest app that signs in and the source of the guest look. Wave J (MESITA-6431, Pato 2026-12-08) brings back a browse-only guest web inside web-landing: Home · Search · Sign in · About, a place at `/place/<id>`, `/app` for Get the app, anonymous only, the phone's look, behind `GUEST_WEB` until J10. Old guest links on [mesita.ai](http://mesita.ai) (gifts, shared places, table QRs, calendar events) answer with an Open Mesita page from web-landing, and Stripe Checkout returns to `mesita.ai/app/return`, which opens the phone app.
- **Money rules live on Docs › Credits**: Stripe, the Credit Account, credit lines, vouchers and their prices, Mesita's fee, Pay Bill, refunds, disputes and closure. Where a line in this domain differs from Credits, Credits is current. Welcome is gone for the MVP (MESITA-6212): the vouchers are Small · Medium · Big.
- **The heart is Like** (MESITA-6041): the heart button on a card and on the place screen reads **Like** / **Liked**; Home's chip, Me's tile and Me's page read **Liked**; toasts, the remove dialog ("Remove from Liked?") and the sign-in gate use the same word. Business Monitor › Customers counts "Liked your place". Routes and keys keep `saved`. Guest copy says only what is true: a reservation's retry note reads "Mesita calls the place again {{when}}."; Generate's free line reads "An AI builds its profile from the web."

History: VIP, Class, invitation codes, split bills and waiter tabs were deleted on 2026-12-03 (MESITA-5446); the guest-led tab flow on 2026-11-29 (MESITA-5238). Until 2026-12-08 this page also held stacked notes on the web guest app's Wallet, Pay, Pay Bill and Me (MESITA-4824 to MESITA-6331); what the phone keeps of them is A2 §14 and §17.

## Topics

- [A2. The mobile app](mobile-app.md)
  - [2. Stack](mobile-app-stack.md)
  - [3. Folder structure](mobile-app-folder-structure.md)
  - [4. The layer rule](mobile-app-layer-rule.md)
  - [5. A feature](mobile-app-feature.md)
  - [6. Routing](mobile-app-routing.md)
    - [6.1 Who may open what](mobile-app-route-access.md)
  - [7. Data](mobile-app-data.md)
    - [7.1 Money](mobile-app-data-money.md)
  - [8. Surviving a backend that changes daily](mobile-app-surviving-backend-changes.md)
  - [9. Design system](mobile-app-design-system.md)
    - [9.1 Design tokens](mobile-app-design-tokens.md)
    - [9.2 Screen states](mobile-app-screen-states.md)
  - [10. Native capabilities](mobile-app-native-capabilities.md)
  - [11. Environments, builds, release](mobile-app-environments-builds-release.md)
    - [11.1 The builder's loop](mobile-app-dev-loop.md)
  - [12. What the stores let the phone app sell (read 2026-12-04, MESITA-5841)](mobile-app-store-rules.md)
  - [13. Two sides: Mesita and Mesita Business (MESITA-6334, 2026-12-07)](mobile-app-business-side.md)
    - [13.1 The Business side, page by page](mobile-app-business-pages.md)
  - [14. The Pay tab: grey ground, one white box (MESITA-6339, 2026-12-07)](mobile-app-pay-tab.md)
  - [15. Token parity: the phone's place screen against the web's (MESITA-6385, 2026-12-08)](mobile-app-token-parity.md)
  - [16. Home, Search and the place cards](mobile-app-home-search-cards.md)
  - [17. Buy Credits and Pay Bill on the phone](mobile-app-buy-and-pay-screens.md)
- [Realtime (every app)](realtime.md)
  - [The events and topics](realtime-topics.md)
  - [The phone client and the bill topic](realtime-phone-and-bill.md)
- [A3. Languages](languages.md)
  - [A3.1 The glossary and the guest app](languages-glossary-and-guest.md)
- [B. The admin console](admin-console.md)
  - [B.1 Places: Multiple Places and Single Place](admin-console-places.md)
  - [B.2 Credit Lines and the People pages](admin-console-credit-lines-and-people.md)
  - [B.3 Configurations](admin-console-configurations.md)
  - [B.4 Limits](admin-console-limits.md)
  - [B.5 Money and Notifications settings](admin-console-money-and-notifications.md)
- [B2. The Business app](business-app.md)
  - [B2.1 The team and the claim](business-app-team-and-claim.md)
  - [B2.2 Monitor](business-app-monitor.md)
  - [B2.3 Profile](business-app-profile.md)
  - [B2.4 Payments](business-app-payments.md)
  - [B2.5 Premier, General and Admin](business-app-premier-general-admin.md)
  - [Business onboarding](business-app-onboarding.md)
    - [The claim and Stripe](business-app-onboarding-claim-and-stripe.md)
    - [Credit and offers](business-app-onboarding-credit-and-offers.md)
- [C. The landing](landing.md)
  - [C1. A place on the web](landing-place.md)
  - [C1.2 Search on the web](landing-search.md)
- [C2. Security headers (every web app)](security-headers.md)
- [D. Gone](gone.md)
- [E. Environment](environment.md)
- [E2. Rollback](rollback.md)
- [F. Vendors, access and secrets](vendors-access-secrets.md)
  - [Mesita Service (service.mesita.ai)](mesita-service.md)
  - [Tickets, outside and inside (MESITA-5215, 2026-11-29)](tickets-outside-and-inside.md)

History pages, kept so nobody rebuilds what they describe:

- [Pay Bill is three steps; Loyalty Cards show pending in green (MESITA-4813, 2026-11-23)](pay-bill-three-steps.md)
- [Me's header is Name | Class over Instagram; VIP is a tile (MESITA-4774, 2026-11-23) — VIP deleted 2026-12-03 (MESITA-5446)](me-header-name-class.md)
- [VIP is back; Offers is Prepay | Pay; Instagram Stories are gone (MESITA-4766, 2026-11-23) — VIP deleted 2026-12-03 (MESITA-5446)](vip-back-offers-prepay-pay.md)
- [Every ticket is a list of steps; the Story ticket has five (MESITA-4747, 2026-11-23) — the Story ticket is gone since MESITA-4766](ticket-steps.md)
- [Me's Cards box reads Card (MESITA-4742, 2026-11-23)](me-cards-box-reads-card.md)
- [Me › Tickets is Vouchers · Visits · Stories · Gifts (MESITA-4738, 2026-11-23) — Stories left Tickets with MESITA-4766](me-tickets-tabs.md)
- [Pay is Prepay | Pay Bill, a black Send Gift, then Nearby Offers | Loyalty Cards (MESITA-4765, 2026-11-23)](pay-nearby-offers-loyalty-cards.md)
- [Pay is Prepay | Pay Bill over Send Gift | Explore Offers; the lists preview each place's offers (MESITA-4748, 2026-11-23)](pay-send-gift-explore-offers.md)
- [Pay is Pay Bill · Prepay | Send Gift · Explore Offers; offers say Voucher and Visit (MESITA-4731, 2026-11-23)](pay-voucher-and-visit-names.md)
- [Business: Monitor has Stories and off states, Visits open as rows, Offers is six boxes (MESITA-4732, 2026-11-23)](business-monitor-visits-offers.md)
- [A place's Offers page has three tabs: Prepay · Pay · Post (MESITA-4714, MESITA-4717, 2026-11-23) — Post is gone since MESITA-4766](place-offers-page-tabs.md)
