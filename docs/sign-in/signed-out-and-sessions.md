# Signed out, sessions and sign out

A visitor needs no account to look around. Signed out, the app shows Home, Search, any place with its menu and contact, and asks for sign-in only when the visitor tries something only a member can do. Once signed in, the app is always in exactly one state, decided by one small function: starting, update required, suspended, onboarding, or open. Sign out signs out this phone only.

## The app's gate

`gateOf` in `apps/mobile/src/features/auth/model.ts` turns the session and the profile into one of five states:

| Gate | When | What shows |
| --- | --- | --- |
| `starting` | The phone's own storage has not answered yet (at most 5 seconds; then the app opens as signed out and adopts a late session) | The app waits |
| `update` | A function answered 426 `update_app` ("Update Mesita to continue."): the build's contract number is under the `MOBILE_MIN_CONTRACT` secret (`_shared/core/http.ts`) | The Update page |
| `suspended` | A function answered 403 `suspended` | The Suspended page with the server's sentence ([The account](../consumers/the-account.md#other-guest-tables)) |
| `onboarding` | Signed in, profile incomplete | [Onboarding](onboarding.md) |
| `open` | Everything else, signed in or not | The app |

## Signed out (anonymous mode)

The bottom bar is **Create · Discover · Sign** (Discover is Home); Sign opens the sign-in page. A visitor who is signed in but not onboarded counts as signed out.

- **One table decides what a visitor may call.** Every Edge Function call goes through `anonymousGate` (`packages/place-profile/src/lib/anonymous-gate.ts`, copied to the phone by `deno task sync-shared`) inside `callEdge` (`apps/mobile/src/lib/edge.ts`). Each function is one of:
  - **open:** public reads and the sign-in and onboarding calls go through.
  - **quiet:** tracking and background reads are answered without a call, so no Social event, no 401 and no paid Google call ever leaves.
  - **action:** a real action (Save, Buy, opening a person, Ask) opens the "Sign in to …" card, which remembers where the visitor stood (and a pending Save) and brings them back after sign-in.
  - A function missing from the table fails quietly without a call.
- **What the server shows a visitor.** Functions that serve visitors use `consumerOrAnonymousRequest`. In Social (`consumer-activity-list`) each person is "Guest" with age and sex, no photo, handle or mark, and every time is rounded to the day. A broken session gets 401 `session_invalid`, never the anonymous view.

## Sessions

- Auth keeps the session on the phone. When Auth refuses it, or a function answers that the session is gone, the app returns to signed out and the sign-in page says "You were signed out. Sign in again."
- A member's cached reads are kept per guest and dropped at sign-out.

## Sign out

Settings' Sign out asks first, then (`signOut` in `session.ts`):

1. Unregisters this phone's push token, after any registration already in flight, so the server keeps no token of this member. A failed unregister is retried at the next sign-in.
2. Clears the session with `scope: "local"`: this phone only, other devices stay signed in. The Business and Admin consoles' Sign out do the same.

Closing the account is a different act: [Closing an account](../consumers/closing-an-account.md).
