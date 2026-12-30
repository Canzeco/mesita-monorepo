# Gone for good

Apps and sites Mesita deleted on purpose. None of them is to be rebuilt. Each keeps one dated line so nobody mistakes an old reference for a missing piece. The apps that exist today are the folders under `apps/`: `mobile`, `web-admin`, `web-business`, `web-landing`, `web-service` and `web-go`.

- **web-consumer**, the web guest app at consumer.mesita.ai: deleted 2026-12-07. `apps/mobile` is the guest app; the browse-only guest web lives inside `apps/web-landing` ([Guest web](../guest-web/overview.md)).
- **partners.mesita.ai**, the partners site: gone with web-consumer, 2026-12-07.
- **Referrals**, the program that paid people for bringing places with a code (`partner` in code): removed 2026-12-30 (Pato, MESITA-8157), never used. No checkout takes a code; a `partner_code` an old phone build sends is ignored. The old addresses `/r/<CODE>`, `/referrals`, `/me/partners` and `/me/referrals` go on to Add a place. The tables `partners`, `partner_codes`, `partner_commissions` and `place_partner_codes`, the code columns of the two purchase tables and their SQL functions stay unused until a later migration drops them; the two scheduled jobs that ran them are stopped.
- **web-validate**, Mesita Validate at check.mesita.ai: deleted 2026-10-10.
- **mobile-business**, the native business scaffold: deleted 2026-10-10. The phone app's Business side and `apps/web-business` serve places ([Business app](../business-app/README.md)).
- **Mesita Mini**, the phone app with only the guest's own places (`apps/mobile/mini`): removed 2026-12-29 (MESITA-8124), never in the stores. Its screens, App Store Connect record, EAS project and ids are now [Mesita Wallet](../mobile-app/two-apps.md)'s (MESITA-8153); its name, its visits card and its stamps are gone.
- **web-rewards**, the visits card at rewards.mesita.ai, with its switched-off page for paying a bill, and the staff's scan of a card in Mesita Service (`service.mesita.ai/card/<code>`): deleted 2026-12-30 (MESITA-8195), with no card ever held in production. The host only forwards, for good, because its QR is on printed paper ([The old host](../guest-web/links.md#the-old-host-rewardsmesitaai)). The server's part goes with MESITA-8169 ([Rewards](../rewards/README.md)).
- **The Notion Rules and Docs pages**: retired. Law lives in `rules/` and knowledge in `docs/`; the Notion pages are never fetched.
