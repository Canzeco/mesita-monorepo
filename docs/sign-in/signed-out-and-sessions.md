# Signed out, sessions and sign out

The phone app has no guest mode: signed out, it shows the sign-in page and nothing else (Pato, 2026-12-13, MESITA-6842: "the hard filter is downloading the app, not creating an account"). The app is always in exactly one state, decided by one small function: starting, update required, suspended, onboarding, or open. Sign out signs out this phone only.

## The app's gate

`gateOf` in `apps/mobile/shared/src/features/auth/model.ts` turns the session and the profile into one of five states:

| Gate | When | What shows |
| --- | --- | --- |
| `starting` | The phone's own storage has not answered yet (at most 5 seconds; then the app opens on sign-in and adopts a late session) | The app waits |
| `update` | A function answered 426 `update_app` ("Update Mesita to continue."): the build's contract number is under the `MOBILE_MIN_CONTRACT` secret (`_shared/core/http.ts`) | The Update page |
| `suspended` | A function answered 403 `suspended` | The Suspended page with the server's sentence ([The account](../consumers/the-account.md#other-guest-tables)) |
| `onboarding` | Signed in, profile incomplete | Only [Onboarding](onboarding.md) |
| `open` | Everything else | Signed out: only the sign-in page. A member: the app |

## Signed out

Sign-in is the whole app: no bar, no Home, no place. A link opened signed out lands there and opens once the guest is a member ([Routing: who may open what](../mobile-app/route-access.md)). An account that has not finished onboarding sees only onboarding.

- **Nothing a member owns leaves the phone without a session.** `callEdge` (`apps/mobile/shared/src/lib/edge.ts`) asks the shared call table (`anonymousGate`, `packages/place-profile/src/lib/anonymous-gate.ts`, copied to the phone by `deno task sync-shared`) before any call with no session: the sign-in and onboarding calls and public reads go; a background read answers empty, unsent; an action is refused with `sign_in`, unsent. It only matters on the sign-in page and for a call caught by a sign-out.
- **Anonymous browsing is the guest web's.** Functions that serve visitors use `consumerOrAnonymousRequest`. In Social (`consumer-activity-list`) each person is "Guest" with age and sex, no photo, handle or mark, and every time is rounded to the day. A broken session gets 401 `session_invalid`, never the anonymous view.

## Sessions

- Auth keeps the session on the phone. When Auth refuses it, or a function answers that the session is gone, the app returns to signed out and the sign-in page says "You were signed out. Sign in again."
- A member's cached reads are kept per guest and dropped at sign-out.

## Sign out

Settings' Sign out asks first, then (`signOut` in `session.ts`):

1. Unregisters this phone's push token, after any registration already in flight, so the server keeps no token of this member. A failed unregister is retried at the next sign-in.
2. Clears the session with `scope: "local"`: this phone only, other devices stay signed in. The Business and Admin consoles' Sign out do the same.

Closing the account is a different act: [Closing an account](../consumers/closing-an-account.md).
