# Gone for good

Apps and sites Mesita deleted on purpose. None of them is to be rebuilt. Each keeps one dated line so nobody mistakes an old reference for a missing piece. The apps that exist today are the folders under `apps/`: `mobile`, `web-admin`, `web-business`, `web-landing`, `web-service` and `web-go`.

- **web-consumer**, the web guest app at consumer.mesita.ai: deleted 2026-12-07. `apps/mobile` is the guest app; the browse-only guest web lives inside `apps/web-landing` ([Guest web](../guest-web/overview.md)).
- **partners.mesita.ai**, the partners site: gone with web-consumer, 2026-12-07.
- **Referrals**, the program that paid people for bringing places with a code (`partner` in code): removed 2026-12-30 (Pato, MESITA-8157), never used. No checkout takes a code; a `partner_code` an old phone build sends is ignored. The old addresses `/r/<CODE>`, `/referrals`, `/me/partners` and `/me/referrals` go on to Add a place. Its tables, columns, SQL functions and scheduled jobs are gone.
- **Memo**, the AI chat that found a place from a guest's own words and prepared a table for them to confirm, in the phone app and on mesita.ai: deleted 2027-01-02 (Pato, MESITA-8237: "kill memo code now"). It had been switched off since 2026-12-17, as not for the first version. Its settings, limits and database columns stay stored with no reader; past views seen in it still count in Business › Views; `/ask` in the phone app opens Search. Git has the code, last in commit `da4b178`.
- **web-validate**, Mesita Validate at check.mesita.ai: deleted 2026-10-10.
- **mobile-business**, the native business scaffold: deleted 2026-10-10. The phone app's Business side and `apps/web-business` serve places ([Business app](../business-app/README.md)).
- **Mesita Mini**, the phone app with only the guest's own places (`apps/mobile/mini`): removed 2026-12-29 (MESITA-8124), never in the stores. Its screens, App Store Connect record, EAS project and ids are now [Mesita Wallet](../mobile-app/two-apps.md)'s (MESITA-8153); its name, its visits card and its stamps are gone.
- **web-rewards**, the visits card at rewards.mesita.ai, with its switched-off page for paying a bill, and the staff's scan of a card in Mesita Service (`service.mesita.ai/card/<code>`): deleted 2026-12-30 (MESITA-8195), with no card ever held in production. The host only forwards, for good, because its QR is on printed paper ([The old host](../guest-web/links.md#the-old-host-rewardsmesitaai)).
- **Rewards**, the free visits card a place gave its guests, with its Apple and Google wallet passes, its printed sheet and the notification a place could send its card holders: the server's functions went 2026-12-30 (MESITA-8196; Pato: "rewards is gone"). Its seven tables, all empty, were dropped after them (MESITA-8202; Pato: "Delete all 11", the four of Referrals included) ([What is left of Rewards](#what-is-left-of-rewards)). Two plans built on it went with it: credits on the loyalty card, and credits for an Instagram Story.
- **Paying a bill in the browser** at one place: its flag, `place_web_pay`, went the same day (MESITA-8196). Buying credits in the browser stays, switched off ([Buy Credits on the web](../vouchers/buy-on-the-web.md)).
- **`consumer-loyalty-card-add`**, the old Add card to Wallet: no phone build ever called it (MESITA-8196). `consumer-my-place-add` adds a place now. `consumer-loyalty-card-remove` stays: phone builds made before 2026-12-28 call it.
- **Instagram for guests**: removed 2027-01-02 (Pato: "REMOVE INSTAGRAM FOR GUESTS", MESITA-8233). No guest can add, see, verify or share a handle, and no Instagram photo is copied. `webhook-instagram-message`, `cron-instagram-token-refresh`, its job `refresh-instagram-token` and the flag `instagram_verification` are gone. A place's Instagram, and Mesita's own on Contact, stay ([What is left of a guest's Instagram](#what-is-left-of-a-guests-instagram)).
- **Social**, members seeing who liked and opened a place: removed 2027-01-02 (MESITA-8234). Three functions stay as empty answers for installed phones, and its rows are kept ([Social](../future/social.md)).
- **The Notion Rules and Docs pages**: retired. Law lives in `rules/` and knowledge in `docs/`; the Notion pages are never fetched.

## What is left of a guest's Instagram

- **Stored data, unread:** `consumer_instagram` and `consumer_instagram_claims` with what guests gave before, and the empty `meta_instagram_token`. Only closing an account touches them, to erase them. Deleting them is Pato's decision. The SQL functions that wrote them have no caller and go with them; `place_shown_handle` answers null.
- **Photos already copied** stay as their owners' profile photos.
- **`consumer-instagram-claim`** is a stub that saves nothing and answers 410 `instagram_removed`, for testers' phone builds from before the removal ([Surviving a backend that changes daily](../mobile-app/surviving-backend-changes.md#4-the-backend-rule)).
- **Secrets:** `META_IG_APP_SECRET`, `META_IG_VERIFY_TOKEN`, `META_IG_ACCESS_TOKEN`, `META_IG_USERNAME` and `INSTAGRAM_PHOTO_COPY`, if set, and the webhook in Meta's dashboard. **Keep `APIFY_KEY`**: enrichment reads places' Instagram with it.

## What is left of Rewards

The database holds nothing of Rewards since `20270212010900_drop_rewards_tables.sql` (MESITA-8202, 2026-12-30): seven empty tables, their functions, the trigger on `consumers`, three limits and two flags. It counts first and stops whole if it finds a row. Its storage bucket, empty, went with MESITA-8217. What is left is outside the database:

- **Secrets:** `REWARD_CARD_SECRET`, and if ever set `APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM`, `APPLE_WWDR_CERT_PEM`, `GOOGLE_WALLET_ISSUER_ID`, `GOOGLE_WALLET_SERVICE_ACCOUNT_JSON`, `REWARD_PASS_SERVICE_URL`, `REWARDS_WEB_URL`. `VISIT_WEB_URL` stays: Pay Bill reads it.

**Never drop** `wallet_loyalty_cards`, `loyalty_cards_contracts` or anything else for the word "loyalty": those are the Wallet's places and the signed Partner agreements. The `place_notice` kind of `consumer_notifications` stays too, for the rows a guest may hold, and so do the old links and rewards.mesita.ai.

**What an installed phone build hears.** A deleted function answers the gateway's 404, with none of Mesita's fields. Each build reads that as an ordinary refusal, `http_404`, never as a crash or a sign-out. In builds of 2026-12-24 to 2026-12-28 a place's card shows one small line in place of the stamps, with a tap to try again; the credits are another read and stay. The visits card of the removed Mesita Mini shows its error page. The Business side's old Loyalty pages show their error with Try again. An answer with no `rewards` in `capabilities`, or no `place_notices` flag, reads as off in every build that asks.
