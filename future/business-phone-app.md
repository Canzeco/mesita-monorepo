# Mesita Business, the phone app

**State: built, switched off and deprecated** (Pato, 2026-12-17). It was never released in a store. Places use the website, business.mesita.ai, and nothing else is offered.

## What it is

**The Business website as a phone app.** It has the same pages, the same words, the same rules and the same server as business.mesita.ai. It decides nothing of its own. The easiest way to think of it is a mirror.

## Who uses what today

| Who | Uses |
| --- | --- |
| Guests | Mesita, the phone app |
| Owners and teams | business.mesita.ai, on a computer or in the phone's browser |
| Waiters | A web page that opens when they scan the guest's QR, on any phone |

## How it works

### The owner

1. Signs in with Google.
2. Adds a place, or claims one that is already on Mesita.
3. Runs it from five pages: **Activity, Profile, Premier, Commerce and General**.

A change made on the website shows in the app, and the other way round, because both call the same functions.

### The two real differences

| | Website | App |
| --- | --- | --- |
| Push to the team | No | Yes. Today only for [bids](bids.md), which are off |
| Premier | Shows it and sells it | Shows it, sells nothing |

Everything else that differs is only a control the phone has of its own: a sheet instead of a window, the photo picker instead of a file picker.

### The waiter

Never needed it. They scan the guest's QR with any phone and the payment page opens.

## What exists today

- **The code,** whole, in `apps/mobile/business`. It shares its parts with the guest's app, and CI still compiles it for that reason.
- **The switch:** `BUSINESS_APP_OPEN` in `src/lib/business-app-open.ts`, one copy in `apps/web-business` and one in `apps/web-landing`. False hides every "Get the app" for it.
- **Its Expo project and its App Store record.** Its first builds went to TestFlight on 2026-12-16.
- **It no longer follows the website.** Until 2026-12-17 every change to the website was made in the app too. That rule ended, so the two drift apart a little more with each change.

How it was built is in [Business app on the phone](../docs/mobile-app/business-app-later.md), [The Business side](../docs/mobile-app/business-side.md) and [Two apps](../docs/mobile-app/two-apps.md).

## What is missing

- Everything the website changed after 2026-12-17.
- The Google Play listing, and the store text for both stores.
- The keys of its production build: Maps and error reports.
- Its two addresses in the list of allowed sign-in returns.
- Proof that a push reaches a team's phones.

## Why it waits

- The website does the whole job. No download, no store review, and a fix reaches every place at once.
- Owners can buy Premier on the website. The app cannot sell it today.
- Its one advantage is the push, and the only push is for bids.
- Keeping two copies of every page doubled the work of each change.

## When to bring it back

**When there is something a place must answer quickly.** Bids are the clear case. Another would be answering a table request on the screen instead of by phone, which is an idea, not a plan.

**Suggestion:** before bringing the whole app back, check whether something smaller is enough: a push from the website in the browser, a text message, or a call from Mesita.

## Steps to bring it back

1. Pato restores the rule that a change to the website is made in the app too (Rules §2).
2. Compare every page with the website as it is that day, and correct the app.
3. Finish the store listings and the production keys.
4. Confirm that pushes reach a team.
5. Build for iPhone and Android, and pass review.
6. Set `NEXT_PUBLIC_BUSINESS_APP_STORE_URL` and `NEXT_PUBLIC_BUSINESS_PLAY_STORE_URL` on Vercel.
7. Set `BUSINESS_APP_OPEN` to true in both files. The blue bar and the store buttons come back.

Step 2 grows with time. After many months it may be cheaper to build a small app with only what needs a quick answer.

## Open questions

- Would a whole mirror be rebuilt, or only a small app for quick answers?
- Would it sell Premier? Then Apple and Google's rules and commissions apply ([What the stores let the phone app sell](../docs/mobile-app/store-rules.md)).
- If it never comes back, when is the code deleted? It costs a little on every change to the shared parts.

## Where the detail lives

[A mirror of the website, deprecated](../docs/mobile-app/business-app-later.md) · [Two apps](../docs/mobile-app/two-apps.md) · [Mesita Business](../docs/business-app/README.md), the website.
