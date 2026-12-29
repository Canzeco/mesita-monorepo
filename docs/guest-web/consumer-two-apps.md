# Two guest apps on the app pages

`/consumer-app` and `/business-portal` both say that Mesita has two guest apps and why (Pato, 2026-12-28, MESITA-8107). These two pages name them **Mesita App** and **Mesita Mini App** (MESITA-8116). The pages' frame, photo, rows and buttons are [The Consumers, Referrals and Business pages](app-and-business.md); this page holds the section about the two apps. The code is `TwoApps` in `components/guest/AppListing.tsx`; the words are `guest.apps.listing.two.*`.

## Two boxes

One box an app, side by side from `md` and stacked on a phone. Each says what the app is for in a sentence or two, then lists the same three products, so what Mini leaves out is seen: Discounts and Reservations are in both, Discovery is only in Mesita. In Mini's box the third line reads "No Discovery", with a dash in place of the check.

- **For Consumers**: "There are two apps." and "One account works in both." Each box has its own iPhone and Android buttons.
- **For Businesses**: "Your customers have two apps: Mesita App and Mesita Mini App." and "You use one: Mesita for Businesses works with both." Mesita is for discovery, Mini for loyalty: those are descriptions, never names. No store buttons, since these apps are not the owner's.

## Why two

Mini names no other app ([Mesita Mini](../mobile-app/mesita-mini.md)), because a restaurant hands it to its own customers. So the website is where a guest learns that Mesita exists. For Consumers says it plainly, in the way music apps tell their users what they may not say inside the app: "inside it we can't show you other places, or even tell you that Mesita App exists. We know, it's not ideal. So we tell you here". For Businesses gives the same fact as a benefit: the place shares Mini without sending its customers to a competitor.

## Mini's store addresses

Mini's buttons read `NEXT_PUBLIC_MINI_APP_STORE_URL` and `NEXT_PUBLIC_MINI_PLAY_STORE_URL` (`lib/app-stores.ts`), under the same rule as Mesita's: unset, a button is inert, with no arrow. Mini is not in a store yet, so both are inert today. A phone that opens `/consumer-app` once Mesita's addresses are set goes to Mesita's store and never sees this section; `/consumer-app?all` keeps the page.
