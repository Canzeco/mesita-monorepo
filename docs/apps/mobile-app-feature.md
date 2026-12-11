# 5. A feature

```txt
src/features/reservations/
  api.ts          one function per Edge Function this feature calls, with its zod schema
  queries.ts      query keys and the useQuery / useMutation hooks
  slots.ts …      pure rules and types, one file per topic. No React, no I/O. Unit-tested.
  screens/        what routes render: reservation-screen.tsx, reserve-screen.tsx
  components/     pieces only this feature uses
  index.ts        what other features may use: hooks, types, rules. Never screens (routes import those from screens/)
```

A file is created only when it has content. A small feature has `api.ts`, `screens/` and `index.ts`; a screen whose read is its own may call `useQuery` itself. Each `api.ts` also states, per function, how its request id behaves ([7. Data](mobile-app-data.md)).

The features, named by the product's nouns (they match the Docs domains where one exists). `src/features/` holds eleven folders:

| Feature | Owns |
| --- | --- |
| `auth` | Sign-in (Apple, Google, phone), the session, the read of my own profile, `gate` and `member` ([6.1](mobile-app-route-access.md)), sign-out, the "sign in to continue" gate, the place to return to, incoming links and share codes |
| `identity` | The onboarding and profile-editing screens (they read and refresh my profile through `auth`) |
| `discovery` | Home's catalog, families, Search (map, suggestions, filters), the active location and the cities, saved places, Find your place |
| `place` | The place screen and its pages: menu, contact, offers, Upgrade, add a place |
| `reservations` | Reserve, the reservation, reschedule, my reservations, the calendar links, the guest plan |
| `wallet` | Credits per place, sending credit |
| `pay` | The Pay tab, the guest QR, the bill at the table, the receipt, buying credits, a gift link, Bid Credits |
| `social` | The feed, a person, a report |
| `notifications` | The list, push registration |
| `settings` | Me's pages: settings, plan, tickets, cards, gifts, refunds, Referrals, contact, integrations, share the app, delete |
| `business` | The Business side (`/business/*`), last in the layer list |

Which feature a route renders, where the names could mislead:

| Route | Feature |
| --- | --- |
| `(tabs)/pay/*` (index, `code`, `receipt`, `bid`, `gift/[token]`), `wallet/place/[id]/buy`, `me/bid` | `pay` |
| `wallet/place/[id]`, `wallet/place/[id]/send`, `wallet/send` | `wallet` |
| `place/[id]/offers`, `place/[id]/upgrade`, `place/add`, `place/add-done` | `place` |
| `place/upgrade` (Find your place), `me/saved` | `discovery` |
| `(tabs)/me/tickets`, `me/plan`, `me/gift`, `me/credit`, `me/partners` and most of `(tabs)/me/*` | `settings` |
| `(tabs)/bookings`, `reservations/[id]/*`, `reserve/[placeId]` | `reservations` |
| `sign-in/*`, `update`, `suspended`, `welcome` | `auth` |
| `onboarding`, `me/profile` | `identity` |
| `business/*`, `kit` | `business` |
