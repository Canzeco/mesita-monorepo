# Routing: who may open what

The file tree says which screens exist; one layout says who may enter them. The app is always in exactly one **gate**, and each gate has its own screens. **The phone app has no guest mode** (Pato, 2026-12-13, MESITA-6842): signed out, the only screen is sign-in. Browsing without an account is the guest web's ([Guest web](../guest-web/README.md)). The tree itself and where tasks land are [Routing](routing.md).

## The gates

The guards live in one file, `consumer/src/app/_layout.tsx`. It reads `gate`, `signedIn` and `member` from `auth` (`useGate`).

| Gate | Set by | Sees |
| --- | --- | --- |
| Starting | Fonts, the stored session and the persisted reads still loading from the device. Nothing here waits for the network | The splash; the navigator is not rendered |
| Update required | Any call answered `update_app` ([Surviving a backend that changes daily](surviving-backend-changes.md)) | Only `update` |
| Onboarding | A profile read that succeeded and lacks a first name, a last name, sex or year of birth, or `onboarded: false` from `consumer-phone-signin` | Only `onboarding` |
| Open | Everything else, including a signed-in guest whose profile could not be read | Signed out: only `sign-in`. A member: the app |

When two gates apply, the higher row wins. Each gate has one way out. There is no Suspended gate: guests are never suspended (MESITA-7275). Update required ends when an update is applied. Onboarding ends when the profile saves, or by Sign out on that screen, so a guest who typed the wrong number is not trapped.

A 401 answered `sign_in` or `session_invalid` is the third refusal `onRefusal` carries: `auth` drops the session on the device, clears the persisted reads, and the app is back on sign-in, which says "You were signed out. Sign in again."

A failed profile read never sends anyone to onboarding and never signs them out. The guest stays a member on the last known profile, and Me shows its error state with Try again.

If the device's own storage has not answered in 5 seconds, Starting gives up: the app opens on sign-in, reports `storage_slow`, and adopts the session if it arrives late.

## The groups

Every root screen is declared once in `ROUTE_GROUPS` (`features/auth/routes.ts`):

| Group | Who | Routes |
| --- | --- | --- |
| Update | The update gate | `update` |
| Signed out | The open gate with no session | `sign-in` |
| Onboarding | A session that owes its profile | `onboarding` |
| Member | An account past onboarding | `(tabs)`, `add-card`, `ask`, `categories`, `location`, `pay`, `place`, `reserve`, `reservations`, `scan`, `social`, `tickets`, `wallet` |

```ts
<Stack>
  <Stack.Protected guard={gate === "update"}>{/* update */}</Stack.Protected>
  <Stack.Protected guard={open && !signedIn}>{/* sign-in */}</Stack.Protected>
  <Stack.Protected guard={onboarding}>{/* onboarding */}</Stack.Protected>
  <Stack.Protected guard={open && member} redirectTo={wall}>{/* the app */}</Stack.Protected>
</Stack>
```

`signedIn` means a session exists; `member` means an account past onboarding. `wall` is `/sign-in` signed out and `/onboarding` for a new account, so a link to any screen lands on the one screen that gate has. No screen inside the app checks for an account: the bar is always Wallet · Buy · Pay · Me, and there is no "Sign in to …" card, Welcome window or signed-out view of a tab.

A screen left out of the table could not be opened at all, and one in two groups would be open to the wrong people, so a jest test (`features/auth/rules.test.ts`) walks `consumer/src/app` and fails unless every root route is in exactly one group. It walks `business/src/app` the same way.

## Mesita Mini

Its layout (`mini/src/app/_layout.tsx`) has Mesita's gates and renders from `MINI_ROUTE_GROUPS`: `update`; `sign-in`; `onboarding`; and for a member `(tabs)`, `add-card`, `pay`, `place`, `reserve`, `reservations`, `scan`, `tickets`, `wallet`. The addresses a link may open are `MINI_PATHS`, `/buy` among them.

Inside the member's group, three routes ask one more thing: Buy Credits (`place/[id]/offers`), Reserve (`reserve/[placeId]`) and Pay Bill (`pay/code` with a `placeId`) open only for one of the guest's own places, and go back to the Wallet for any other (`OwnPlaceOnly`, MESITA-8079). It is a convenience for a guest who followed a stale link, not security: the server decides every call by its own rules, so no auth test pins it, and a list that could not be read lets the page through to say what failed. A place's card (`wallet/place/[id]`) already goes back to the Wallet when the place is not theirs.

## Mesita Business

Its own layout (`business/src/app/_layout.tsx`) has the same gates and renders from `BUSINESS_ROUTE_GROUPS`:

| Group | Routes |
| --- | --- |
| Update | `update`, as in Mesita |
| Everyone | `index` (a redirect to the frame or to Sign in), `kit` |
| Anonymous only | `sign-in`: Google or an 8-digit email code |
| Signed in | `business`, `delete-account` |

Signed in means a session exists, a finished guest profile or not: Business has no members-only group and never asks for onboarding. A link opened signed out lands on Sign in and comes back. There are no organizations: who may open a place is its own team, owner, editors and viewers, read by `business-identity-get`, and the server checks every call.

### Every Business route

Under `business/src/app/business/`, behind the door (`business/_layout.tsx`, [The door](business-side.md#the-door-who-may-enter)). "The team" is the place's owner, editors and viewers; Mesita staff open every place.

| Route | Who opens it | Web page |
| --- | --- | --- |
| `index` | Any account past the door: one owned place opens it, else Places | `/` |
| `google` | An Apple or phone account, to link Google | none |
| `places` · `account` · `add` | Any account past the door | `/places` · `/account` · `/add` |
| `claim/[placeId]` | Any account past the door | `/claim/<id>` |
| `join/[id]` | Any account; the invite's email decides | `/join/<id>` |
| `place/[placeId]` (index) | The team: opens Activity › Customers (MESITA-7738) | `/places/<id>` |
| `place/[placeId]/bids` | An old address: opens `past-bids`, keeping `?open=` | `/bids`, the same redirect |
| `customers` · `views` · `likes` · `bookings` | The team | `/activity/<tab>` |
| `reward-events` | The team, while Rewards is on or at a test place; anywhere else opens Customers | `/activity/rewards` |
| `visits` | An old address: opens `bills`, keeping `?id=` and `?customer=` | `/activity/visits`, the same redirect |
| `bills` · `vouchers` · `past-bids` · `advances` · `gifts` · `card-payments` · `payouts` | The team; Set up Payments until the place is onboarded | `/activity/<tab>` (`card-payments` is `money`) |
| `profile` | The team; a viewer reads, nothing edits | `/profile` |
| `rewards` · `rewards/[view]` (`preview`, `card`, `notifications`, `qr`), the menu's Loyalty | The team, while Rewards is on or at a test place; anywhere else opens Customers. A viewer changes nothing | `/rewards`, `/rewards/<view>` |
| `premier` | The team; nothing is sold on the phone | `/premier` |
| `payments` · `payments/[view]` (`setup`; `manage`, the menu's Prepaid; `terminate` opens Settings › Place) | The team; the steps are the owner's | `/payments`, `/payments/<view>` |
| `card` | The team, while Card is on; anywhere else opens Customers. It says Card isn't available yet | `/card` |
| `settings` · `settings/[view]` (`team`, `place`) | The team; Place is the owner's; inviting and roles are the owner's and staff's | `/settings`, `/settings/<view>` |
| `admin` · `admin/[view]` | Mesita staff; anyone else lands on Profile | `/admin`, `/admin/<view>` |
| `team` · `general` · `onboard` | Old links: open Settings › Team, Settings › Team, Payments | redirects |

A place the account does not run answers 404 and the frame says "Not your place"; a page the server keeps for the owner answers `owner_only` and shows the owner-only card. An unknown Payments or Admin view opens the page itself.

## Coming back after sign-in

`auth` owns the return. Every incoming link passes `+native-intent.tsx`, which hands its path to `rememberTarget`. Signed out, the router lands on sign-in and the path waits.

The remembered target is one in-memory value. It is kept until the stored session has settled (so a signed-in guest opening a link on a slow start is not sent to sign-in), survives the SMS code and onboarding, is used once when the gate is open and `member` is true, and is accepted only when it is a path in the tree (`isAppPath`). With nothing remembered, a guest who signs in lands on Home.

A new account sees onboarding and nothing else until the profile saves; Sign out is on that screen. Mesita Business never asks for onboarding: its own layout opens `/business` for any signed-in account ([Two apps](two-apps.md)).
