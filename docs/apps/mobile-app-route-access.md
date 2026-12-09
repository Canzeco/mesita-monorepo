# 6.1 Routing: who may open what

The gates the root layout sets and the screens each kind of guest may open. The tree and where a finished task lands are [6. Routing](mobile-app-routing.md).


The file tree says what exists; layouts say who may enter. A layout guards its own children, so the guards are in two files: `src/app/_layout.tsx` for the root screens and `src/app/(tabs)/me/_layout.tsx` for Me's pages. Both read the same two values from the `auth` feature, `gate` and `member`. The app is in exactly one gate at a time:

| Gate | Set by | Sees |
| --- | --- | --- |
| Starting | Fonts, the stored session and the persisted reads are still loading from the device. Nothing in this gate waits for the network | The splash screen stays up |
| Update required | Any call answered `update_app` (section 8) | Only `update` |
| Suspended | Any call answered 403 with code `suspended` (the backend's `refuseSuspended`) | Only `suspended` |
| Onboarding | A profile that was read successfully and lacks a required field (first name, last name, sex, year of birth), or `onboarded: false` from `consumer-phone-signin` | `onboarding`, and the everyone group as anonymous (`browsing = open \|\| onboarding` in `_layout.tsx`, MESITA-5522); an app reopened mid-onboarding lands on Home |
| Open | Everything else, including a signed-in guest whose profile could not be read | The app, split by who is looking (below) |

When two gates apply, the higher row of the table wins. Each gate has one way out: Update required ends when an update has been applied; Suspended ends on sign-out or account deletion, both offered on that screen (a suspended guest can still call `consumer-profile-get` and `consumer-account-delete`); Onboarding ends when the profile saves, or by Sign out, which is on that screen (a guest who typed the wrong number is not trapped).

A 401 answered `sign_in` or `session_invalid` is the third thing `onRefusal` carries: `auth` drops the session on the device, clears the persisted reads and the guest is anonymous again, in the open gate.

A failed profile read never sends anyone to onboarding and never signs them out. The guest stays in the open gate as a member, on the last known profile if one is persisted, and Me shows its error state with Try again until the read succeeds.

Inside the open gate (and, for the everyone and signed-in groups, the onboarding gate), every root screen is declared once in `ROUTE_GROUPS` (`features/auth/routes.ts`), in one of four groups:

| Group | Routes |
| --- | --- |
| Everyone | `(tabs)`, `place` (its index, menu and contact; `place/[id]/_layout` walls Offers and Report, `place/_layout` walls Add, both to sign-in), `categories`, `location`, `kit`: the web's `OPEN_ROUTES` (MESITA-5511). Pay and Me show the sign-in invitation in place for an anonymous visitor |
| Anonymous only | `sign-in`, `welcome` |
| Members only | `reserve`, `reservations`, `social`, `wallet` (MESITA-5511) |
| Signed in | `business`: any signed-in account, onboarded or not; its own door asks for Google (A2 §13) |

```ts
<Stack>
  <Stack.Protected guard={gate === "update"}><Stack.Screen name="update" /></Stack.Protected>
  <Stack.Protected guard={gate === "suspended"}><Stack.Screen name="suspended" /></Stack.Protected>
  <Stack.Protected guard={gate === "onboarding"}><Stack.Screen name="onboarding" /></Stack.Protected>
  <Stack.Protected guard={gate === "open"}>
    {/* everyone */}
    <Stack.Protected guard={!member}>{/* sign-in */}</Stack.Protected>
    <Stack.Protected guard={member} redirectTo="/sign-in">{/* members only */}</Stack.Protected>
  </Stack.Protected>
</Stack>
```

The groups are one data table in `features/auth` that both layouts render from, so the guard and its test read the same list. A screen left out would be open to everyone, so a jest test walks `src/app` and fails unless every root route is in exactly one group of that table and every Me page but `index` is in Me's. The navigator is not rendered at all while the gate is Starting.

`(tabs)/me/_layout.tsx` wraps every Me page except `index` in the same `Stack.Protected guard={member} redirectTo="/sign-in"`, so a link to `/me/profile` while signed out lands on sign-in.

Returning after sign-in has one owner, the `auth` feature. An action that needs an account calls `useRequireAccount(path, intent?)`, and a tap into a member screen calls `useMemberPush()`; without an account both open the web's "Sign in to …" card (`SignGate`, mounted in the root layout; Sign in / Not now, the words from `place-profile/lib/anonymous-gate`, MESITA-5511, the web's MESITA-4288). Only Sign in remembers the screen to return to and opens `sign-in`; a Save asked for while signed out is made once the guest is back past onboarding (`usePendingSave`, in memory, one use, 30 minutes). A link to a member screen while signed out was already handed to `auth` by `+native-intent.tsx` (rule 9), and the member guard sends the guest to `sign-in`. The remembered target is one in-memory value: it is kept until the stored session has settled (so a signed-in guest opening a link on a slow start is not sent to sign-in and stranded), survives the SMS code and onboarding, is used once when the gate is open and `member` is true, and is accepted only when it is a path in this tree.
