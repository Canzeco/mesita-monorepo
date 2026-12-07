# 5. A feature

```txt
src/features/reservations/
  api.ts          one function per Edge Function this feature calls, with its zod schema
  queries.ts      query keys and the useQuery / useMutation hooks (the only file that touches TanStack Query)
  model.ts        pure rules and types. No React, no I/O. Unit-tested.
  screens/        what routes render: reservation-screen.tsx, reserve-screen.tsx
  components/     pieces only this feature uses
  index.ts        what other features may use: hooks, types, rules. Never screens (routes import those from screens/)
```

A file is created only when it has content. A feature with one screen and no rules has `api.ts`, `queries.ts` and `screens/`. Each `api.ts` also states, per function, how its request id behaves (below).

The features, named by the product's nouns (they match the Docs domains where one exists):

| Feature | Owns |
| --- | --- |
| `auth` | Phone sign-in, the session, the read of my own profile, `gate` and `member` (section 6), sign-out, account deletion, the "sign in to continue" gate and the place to return to |
| `identity` | The onboarding and profile-editing screens (they read and refresh my profile through `auth`), Class (Regular, VIP, codes), Plan (read-only), privacy |
| `discovery` | Home's catalog, families, Search (map, suggestions, filters), the active location, saved places |
| `place` | The place screen and its pages: menu, contact, report, add a place |
| `reservations` | Reserve, the reservation, reschedule, my reservations |
| `offers` | A place's offers shop and buying |
| `wallet` | Credits per place (Loyalty Cards), gifts, cards and payment methods |
| `pay` | The guest QR, the bill at the table, the receipt, splitting |
| `tickets` | Finished money movements: visits, vouchers, gifts, refunds |
| `social` | The feed, a person |
| `notifications` | The list, push registration |
| `settings` | Settings, contact, feedback, integrations, share the app |

Which feature a route renders, where the names could mislead:

| Route | Feature |
| --- | --- |
| `(tabs)/pay/index` (the tab reads Pay, the screen is the wallet) | `wallet` |
| Root `wallet/*`, `me/gifts` | `wallet` |
| Root `pay/*` | `pay` |
| `place/[placeId]/offers/*` | `offers` |
| `me/tickets/*` | `tickets` |
| `me/reservations`, `reservation/*`, `place/[placeId]/reserve` | `reservations` |
| `sign-in/*`, `update`, `suspended` | `auth` |
| `onboarding`, `me/profile`, `me/class/*`, `me/plan` | `identity` |
