# Rewards: the card in a wallet

A guest can keep their [card](README.md) in Apple Wallet or Google Wallet. It is the same card: the same count, the same QR the staff scan, the same picture. When a visit counts, the card fills or the reward is given, the pass in the wallet changes by itself.

**State: built, never opened on a device.** The server and the page's button are written and tested without Apple or Google. Neither account exists yet, so nothing was ever signed with a real certificate, added to a real wallet, or pushed to a phone. Until Pato does the two setups below, every wallet door answers 503 `not_configured` and the page shows no button. The phone app has no wallet button; this is the guest's page only.

## What the guest sees

On the card's page, under the QR, one button: **Add to Apple Wallet** on an iPhone, **Add to Google Wallet** on Android. A computer, an iPad and a browser inside another app (Instagram and the like) show none. The button is there only when all of these hold:

1. The card shows its QR now (`active`, `full` or `left_full`).
2. The card's read says that wallet is set up: `wallets.apple` or `wallets.google` from `consumer-reward-card-get`.
3. That wallet's badge artwork is in the app (below).

Pressing it shows "Getting your card ready". Apple's opens Wallet's own sheet; Google's goes to Google's save page. If it fails the guest is back on the card with "We couldn't add your card to your wallet. Try again."

### The badges

Apple and Google allow their button only as their own artwork, unchanged, in the guest's language. Those files are not in the repo: an agent may not redraw them, and they must be downloaded by hand from

- Apple: `https://developer.apple.com/wallet/add-to-apple-wallet-guidelines/`
- Google: `https://developers.google.com/wallet/generic/resources/brand-guidelines`

Put the English and Spanish SVG of each under `apps/web-rewards/public/wallet/`, as downloaded, and list them in `WALLET_BADGES` in `apps/web-rewards/src/lib/wallet.ts`. A wallet with no badge listed draws no button, whatever the server says.

## What the pass holds

The place's name, "N of M" visits, the reward's line if the place wrote one, the card's QR, and "Powered by Mesita" unless the place is Premier. Its strip is the [drawn card](pictures.md). It carries the place's position, so the phone can show it on the lock screen nearby, only while the owner's **Nearby notice** is on. It holds nothing that names the guest. Its words are English with Spanish for a phone in Spanish.

A card with no QR (the place's card off, Rewards paused, or the guest left) shows no QR in the wallet either; a card the guest left reads as void.

## The doors

| Door | Who calls | What it does |
| --- | --- | --- |
| `consumer-reward-pass-get` | the page's server, as the guest | `{ place_id, wallet }`. Apple: the signed `.pkpass` file. Google: writes the card to Google, answers `{ ok, url }`, the save link. 404 `no_card` when it is not this guest's card, 409 `no_pass` when the card shows no QR. |
| `public-reward-pass-serve` | Apple Wallet itself, no session | Apple's five calls, below. |

Both answer 503 `not_configured` while that wallet's secrets are missing or do not read, and the body holds that code and nothing else. Which secret, and why, is in the function's log with the issue that sets it. 503 `not_ready` is the card's own key, `REWARD_CARD_SECRET`.

A pass carries one address, and Apple adds its own paths to it, so its five calls are one function. `REWARD_PASS_SERVICE_URL` can name another address for a test project; the default is this project's `public-reward-pass-serve`. **That address is written into every pass and must never move.**

| Apple's call | Answer |
| --- | --- |
| `POST v1/devices/<device>/registrations/<pass type>/<serial>` with `{ pushToken }` | 201 registered, 200 already |
| `DELETE` the same path | 200. Removes that phone's registration for that card, nothing else. |
| `GET v1/devices/<device>/registrations/<pass type>?passesUpdatedSince=` | the serials of that phone's cards that changed, or 204 |
| `GET v1/passes/<pass type>/<serial>` | the pass, or 304 when it has not changed |
| `POST v1/log` | 200; 413 over 16 KB. Only how many lines and bytes arrived is logged, never a word of them. |

### Who may call

The serial is the card's own id. Register, unregister and the pass need `Authorization: ApplePass <token>`. The token is `p1.<epoch>.<signature>`, made from `REWARD_CARD_SECRET` for that one card and written inside its pass (`_shared/rewards/card-code.ts`). Nothing is stored: the door checks the signature for the serial in the path, in constant time, before it reads anything. So a wrong token costs no database call, one card's token opens no other card, and a pass made before the card's code was ended is refused (401). Apple sends no token on "what changed"; that call answers only serials, for the device id Wallet itself registered.

Changing `REWARD_CARD_SECRET` ends every pass's token along with every card's code: each guest adds the card again.

## Keeping the pass current

Every door that changes a card calls `passChanged` (`_shared/rewards/pass-notify.ts`) after it has answered: the scan (counted, filled), Given, leaving and coming back. It never fails or slows its caller.

- **Apple:** an empty push to each phone registered for the card. The phone then asks what changed and fetches the pass. A phone Apple says is gone is unregistered. The push needs a connection opened with the certificate (`Deno.createHttpClient`); if the Edge runtime does not offer it, the push is skipped and logged as `apns_unavailable`, and the pass still updates when the guest pulls it down in Wallet. **Whether the runtime offers it is not known until the first real push.**
- **Google:** the card's object is replaced through Google's API and Google carries it to the phone. A card that is in no Google Wallet answers 404 there, which is ignored.

`reward_pass_devices` holds Apple's registrations: one row a phone a card, with its push token and the card's code epoch at the time. RLS on, no policy, service role only. Ten phones a card at most; the oldest goes. It empties with the card. The migration is `20270211230100_reward_pass_devices.sql`; its test is `supabase/supabase/tests/database/reward_pass_devices.test.sql`.

## Setting it up

Both are Pato's. Each secret is a Supabase Edge Function secret; a new value works on the next call, with no deploy.

**Apple (MESITA-7734).** In the Apple Developer account make a Pass Type ID (`pass.ai.mesita.rewards`) and its certificate, and export it as a `.p12`. Then, on the Mac:

```
openssl pkcs12 -in pass.p12 -clcerts -nokeys -out cert.pem
openssl pkcs12 -in pass.p12 -nocerts -nodes -out key.pem
openssl x509 -inform der -in AppleWWDRCAG4.cer -out wwdr.pem
```

`AppleWWDRCAG4.cer` is Apple's intermediate, from `https://www.apple.com/certificateauthority/`; use the one that signed the certificate. Paste the three files, whole, as `APPLE_PASS_CERT_PEM`, `APPLE_PASS_KEY_PEM` (no password) and `APPLE_WWDR_CERT_PEM`. The pass type and the team are read from the certificate. It expires after a year: an expired one answers `not_configured`, and the log says so.

**Google (MESITA-7735).** In the Google Pay & Wallet Console create the issuer and ask for publishing access. In Google Cloud turn on the Google Wallet API, make a service account, and add its email as a user of the issuer. Paste the issuer's number as `GOOGLE_WALLET_ISSUER_ID` and the service account's JSON key file, whole, as `GOOGLE_WALLET_SERVICE_ACCOUNT_JSON`.

Then add the badges, and open a card on an iPhone and on an Android phone. That first open is the first real test.

## Work on it

```
deno test --allow-all _shared/rewards/
```

It signs a pass with a certificate made in the test and checks the signature with `openssl`, checks Google's save link against the test key, and walks Apple's doors: a wrong token, another guest's card, an ended code, a phone that unregisters, missing secrets, an oversized log.
