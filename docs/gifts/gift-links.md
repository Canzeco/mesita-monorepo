# Gift links

A gift link is `mesita.ai/g/<key>`, where the key is six random letters and digits. Because whoever holds the key can take the money, the server never stores the key in the clear, caps wrong guesses, and shows a signed-out visitor only a narrow preview. This file covers the key, how it is stored, the wrong-key cap and the previews on the phone and the web.

## The key

- **Six characters** from `[A-Za-z0-9]`, drawn without bias from the system's secure random generator (`mintGiftToken` in `_shared/wallet/gift.ts`): about 57 billion keys. Older 22-character keys still work (`isGiftToken`).
- **Never reused.** `wallet_send_credit` refuses a key any gift ever had (`code_taken`); the Edge Function draws again, at most 5 times, then answers 500.
- **Stored as a keyed hash.** `wallet_gifts.token_hash` holds the key's HMAC-SHA-256 under a secret derived (HKDF-SHA-256) from `SUPABASE_SERVICE_ROLE_KEY` (`hmacGiftToken`, `_shared/wallet/gift-seal.ts`), so a copy of the database alone cannot brute-force the open gifts. A row still under the old unsalted SHA-256 is moved to its HMAC the first time its link is looked at or taken.
- **Also stored sealed.** `token_sealed` holds the key encrypted (AES-GCM under another HKDF-derived key), so the sender can see the link again (`consumer-gift-link-get`). A gift sent before sealing existed has no sealed key: it can only be taken back.

## The wrong-key cap

Every look-up first counts the attempt and checks the cap in one call, under the bucket's lock (`wallet_gift_link_guard`), so parallel guesses cannot all slip past a check made before any is recorded. A key that turns out to be a real link gives its attempt back, so only wrong keys count.

- **Per signed-in guest**: 10 wrong keys an hour (`GIFT_MISS_CAP.guest`), across look and take. Past it, 429 `too_many_tries`, "Too many wrong links. Try again in an hour."
- **For the public preview as a whole**: 300 an hour (`GIFT_MISS_CAP.preview`). Past it, the preview answers `gone`.
- A guard that cannot answer stops the look-up (fail closed).

## The preview, before sign-in

`consumer-gift-preview-get` (public, no session) lets a signed-out visitor see what the link is:

- An **open** or **claimed** link of the current payments mode answers its status, amount, currency, the place (name and photo) and the sender (first name and photo). Never the recipient or any id. The place is read with the public client, so a place the public catalog hides answers `place: null`.
- A **taken-back** link answers its status alone: no amount, no place, no sender.
- An unknown key, the other payments mode and the wrong-key cap all answer the same 404 `gone`.

**On the phone**, the app has no signed-out view: a signed-out guest who opens a link signs in first and returns to the gift ([Links](../links/README.md#a-gift)).

**On the web**, `mesita.ai/g/<key>` (`apps/web-landing/src/app/(guest)/g/[token]/page.tsx`) is a read-only card in the guest frame, when the guest web is switched on ([Guest web](../guest-web/README.md)): **Sent** for an open link, with a button to get the app and take it there; **Received** for a taken one; **Taken back** (grey) with "Your friend took this credit back." and no amount or button. Anything else reads "That link isn't here." The page reads the preview on the server, logs nothing, fires no analytics, and sends `no-store` and `no-referrer`, because the key is a secret. Its share card shows the amount and the place; the page is never indexed. After installing the app, the friend opens the link again: there is no deferred deep link.
