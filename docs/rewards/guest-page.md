# Rewards: the guest's page

> Part of [Rewards](README.md).

The place's printed QR opens `rewards.mesita.ai/<place id>`: that place's card, and nothing of any other place. Behind a flag, off today, it also shows the guest's credits there and pays a bill ([Credits and Pay Bill on the web](pay-page.md)). There is no app to install and no other place on the page. It is `apps/web-rewards`, a small app of its own, because mesita.ai never signs anyone in. It is the one web page where a guest signs in. What it may ask is [The doors](doors.md).

## Getting the card

1. **The card first.** Signed out, the page shows the place, its picture, how many visits fill the card and the reward.
2. **Sign in.** Continue with Google, then Continue with phone. "Use the same one each time" sits under them, then what the place will see (first name, last initial, visits), then the terms and the privacy policy.
3. **What is missing.** The year of birth (14 and over), and the first name only when Mesita has none; Google's is filled in to start with. Never sex. Under them, **Instagram (optional)** (Pato, 2026-12-24, MESITA-7770): a typed username is saved as any handle is, Not verified and seen by other members ([Instagram, for Social](../social/instagram-for-social.md)), and the line under the field says so. It is there for [the Story stamp](story-stamp.md), which is not built (MESITA-7771). Blank saves nothing; a text that is no username is refused before the card. **Get the card** saves them and joins. A guest with nothing missing skips this step and is never asked.
4. **The card.** The picture, N of M visits, the reward, the guest's QR titled "Visits card", and "Powered by Mesita" unless the place has Premier.

The press that signs in is also the press that joins, so a guest with a finished profile goes straight from Google to the card. An address never joins anyone: the press is remembered in a cookie for fifteen minutes, and a crafted link does nothing. Signed in without the card, the page offers **Get the card**.

Where the place has no card now, the page says so and offers **I already have a card**, which signs in: a full card is owed under every switch, so its guest can always reach it.

Inside another app's browser (Instagram, Facebook, TikTok and others), where Google refuses to sign in, only the phone way shows, with "To use Google, open this page in your browser".

## While it is open

The page reads its card again every 5 seconds, every 15 after two minutes, and stops after ten, when **Refresh** appears. It also stops once today's visit has landed on a card that is not full, and never reads while hidden. So the guest sees "Visit counted", "Your card is full" or "Reward given" without touching the phone. After three failed reads it says so, keeps the last card and its QR, and tries every 30 seconds. A phone taken out again after the ten minutes starts them anew.

Under the QR a phone shows its wallet's button, once that wallet is set up: [The card in a wallet](wallet-passes.md).

A state with no QR says why: the place's card is off, or Rewards is paused, and the visits are kept. **Leave this card** asks once more. A guest who left can get the same card back; one who left a full card still has its QR.

## On the phone

The phone app has no visits card with a QR: the QR the staff scan is on this page. The app's [Wallet](../mobile-app/wallet-buy-pay.md#the-wallet) draws the stamps on a place's card there; the place's own card page is its credits, with no stamps (Pato, 2026-12-28, MESITA-8099).

## Two ways in, two accounts

Google and a phone number are two Mesita accounts unless they are connected, and each would hold its own card. Nothing merges them. So a guest who came in by phone is offered **Connect Google** under the card, which puts both on one account (`linkIdentity`). A Google account that already has its own Mesita account is refused, and the page says to keep using the phone. A guest who knows Mesita's phone app gets the same account here by using the same way in; Apple is not offered.

A Rewards guest who later opens the phone app signs in with the same account and is asked there for what the app needs.

## The session

- **Only the server holds it.** The cookies are HttpOnly, Secure and SameSite=Lax, and last 400 days, so the next visit opens straight on the card. No script on the page can read them.
- **The phone code is sent and checked in the browser**, by a client that stores nothing, so Supabase's limits count the guest's address and not this server's. The session it gets is handed to the server and forgotten.
- **Each POST must come from the site's own page** (`same-origin.ts`). Sign out ends this browser only.
- A session the server no longer takes reads as signed out, on the same card. When Supabase Auth does not answer, that counts as a failed read, so the open card and its QR stay.

`consumer-phone-signin` runs after every way in, before anything is saved or joined: it makes the guest's row.

## Running it

Vercel project `mesita-web-rewards`, built from `main` only. Google needs `https://rewards.mesita.ai/auth/callback` on the list of allowed addresses in Supabase's dashboard; without it Google returns to another site. The phone way does not need it. The page's words are in `src/i18n/locales/`; like the staff's page it follows the browser's language and has no setting, and Admin › Translation does not edit it.
