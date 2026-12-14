# Routing: who may open what

The file tree says which screens exist; two layouts say who may enter them. The app is always in exactly one **gate**, and inside the open gate every root screen belongs to one of three **groups** (everyone, anonymous only, members only). Both are read from the `auth` feature. The tree itself and where tasks land are [Routing](routing.md).

## The gates

The guards live in two files: `src/app/_layout.tsx` for root screens and `src/app/(tabs)/me/_layout.tsx` for Me's pages. Both read `gate` and `member` from `auth`.

| Gate | Set by | Sees |
| --- | --- | --- |
| Starting | Fonts, the stored session and the persisted reads still loading from the device. Nothing here waits for the network | The splash; the navigator is not rendered |
| Update required | Any call answered `update_app` ([Surviving a backend that changes daily](surviving-backend-changes.md)) | Only `update` |
| Suspended | Any call answered 403 `suspended` (the backend's `refuseSuspended`) | Only `suspended` |
| Onboarding | A profile read that succeeded and lacks first name, last name, sex or year of birth, or `onboarded: false` from `consumer-phone-signin` | `onboarding`, and the everyone group as anonymous; an app reopened mid-onboarding lands on Home |
| Open | Everything else, including a signed-in guest whose profile could not be read | The app, split by group |

When two gates apply, the higher row wins. Each gate has one way out. Update required ends when an update is applied. Suspended ends on sign-out or account deletion, both on that screen (a suspended guest can still call `consumer-profile-get` and `consumer-account-delete`). Onboarding ends when the profile saves, or by Sign out on that screen, so a guest who typed the wrong number is not trapped.

A 401 answered `sign_in` or `session_invalid` is the third refusal `onRefusal` carries: `auth` drops the session on the device, clears the persisted reads, and the guest is anonymous again in the open gate.

A failed profile read never sends anyone to onboarding and never signs them out. The guest stays a member on the last known profile, and Me shows its error state with Try again.

If the device's own storage has not answered in 5 seconds, Starting gives up: the app opens as anonymous, reports `storage_slow`, and adopts the session if it arrives late.

## The groups

Every root screen is declared once in `ROUTE_GROUPS` (`features/auth/routes.ts`):

| Group | Routes |
| --- | --- |
| Everyone | `(tabs)`, `place` (its index, menu and contact; `place/[id]/_layout` walls Offers and Upgrade, `place/_layout` walls Find your place, all to sign-in; Create a place needs no account), `categories`, `location`. Pay and Me show a sign-in invitation in place for an anonymous visitor |
| Anonymous only | `sign-in`, `welcome` |
| Members only | `reserve`, `reservations`, `social`, `wallet` |

```ts
<Stack>
  <Stack.Protected guard={gate === "update"}>{/* update */}</Stack.Protected>
  <Stack.Protected guard={gate === "suspended"}>{/* suspended */}</Stack.Protected>
  <Stack.Protected guard={browsing}>{/* everyone */}</Stack.Protected>
  <Stack.Protected guard={onboarding}>{/* onboarding */}</Stack.Protected>
  <Stack.Protected guard={browsing && !signedIn}>{/* anonymous only */}</Stack.Protected>
  <Stack.Protected guard={open && member} redirectTo={signInHref}>{/* members only */}</Stack.Protected>
</Stack>
```

`browsing` is `open || onboarding`. `signedIn` means a session exists; `member` means an account past onboarding. Me's layout wraps every Me page but `index` (`ME_PAGES`) in `Stack.Protected guard={member}`, so a link to `/me/profile` while signed out lands on sign-in.

A screen left out of the table would be open to everyone, so a jest test (`features/auth/rules.test.ts`) walks `src/app` and fails unless every root route is in exactly one group and every Me page but `index` is in `ME_PAGES`. It walks `src/app-business` the same way.

## Mesita Business

Its own layout (`src/app-business/_layout.tsx`) has the same gates and renders from `BUSINESS_ROUTE_GROUPS`:

| Group | Routes |
| --- | --- |
| Everyone | `index` (a redirect to the frame or to Sign in), `kit` |
| Anonymous only | `sign-in` |
| Signed in | `business`, `delete-account` |

Signed in means a session exists, a finished guest profile or not: Business has no members-only group and never asks for onboarding. A link opened signed out lands on Sign in and comes back.

## Coming back after sign-in

`auth` owns the return. An action that needs an account calls `useRequireAccount(path, intent?)`; a tap into a member screen calls `useMemberPush()`. Without an account both open the "Sign in to …" card (`SignGate`, mounted in the root layout; Sign in / Not now, worded by the shared anonymous gate). Only Sign in remembers the screen to return to and opens sign-in. A Save asked for while signed out is made once the guest is back past onboarding (`usePendingSave`: in memory, one use, 30 minutes).

The remembered target is one in-memory value. It is kept until the stored session has settled (so a signed-in guest opening a link on a slow start is not sent to sign-in), survives the SMS code and onboarding, is used once when the gate is open and `member` is true, and is accepted only when it is a path in the tree (`isAppPath`).

An account mid-onboarding is anonymous for every member wall: every "Sign in" (the card, the walls, Pay, Location, the Sign tab) sends it to `/onboarding` instead (`useSignInHref`). Right after a sign-in that still owes the profile, the root layout opens onboarding at once; it has Back. Mesita Business never asks for onboarding: its own layout opens `/business` for any signed-in account ([Two apps](two-apps.md)).
