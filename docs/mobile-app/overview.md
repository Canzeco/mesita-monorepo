# The mobile app

`apps/mobile` is three native apps for iPhone and Android, built with Expo SDK 58 as one workspace of three app packages on shared code ([The phone apps](two-apps.md)): **Mesita**, the guest's guide and wallet; **Mesita Wallet**, the guest's wallet alone; and **Mesita Business**, the owner's. It calls the same Edge Functions as the web apps, never the database, and shows the server's amounts without working them out. This page says what the app is for, who uses it and the rules that hold on every screen.

## Who uses it

- **Guests** sign in first (Apple, Google or a phone code): neither guest app has a guest mode, and signed out each shows only sign-in (MESITA-6842). In Mesita they then find a place on Home or Search, reserve, buy credits, pay a bill and send a gift; in Mesita Wallet they do the last four at their own places alone ([Mobile Discovery](mobile-discovery.md)). Sign-in itself is [Sign-in](../sign-in/README.md); the account is [Consumers](../consumers/README.md).
- **Owners and editors of a place** use the Mesita Business app, signed in with Google ([The Business side](business-side.md)).
- **Mesita staff** see every place in Mesita Business, plus its Admin page.

mesita.ai's browse-only guest pages are a separate app, `apps/web-landing` ([Guest web](../guest-web/README.md)). Mesita itself also runs in a browser, at app.mesita.ai, from this same code ([Mesita on the web](web.md)); there is no other web guest app that signs in, and none is to be built.

## How a guest moves through it

1. The app opens on sign-in, or on its first tab for the remembered member: Home in Mesita, the Wallet in Mesita Wallet. Nothing waits for the network before the first screen ([Routing: who may open what](route-access.md)).
2. Every screen but sign-in needs an account. A link opened signed out waits and opens after sign-in.
3. A new account owes its profile (name, sex, year of birth) before it is a member; until then it sees only onboarding.
4. Money tasks open above the tabs and end on their result: a purchase on the place's Credits, a bill on its receipt ([Routing](routing.md), [The money screens](buy-and-pay-screens.md)).

## What holds everywhere

- **One way to the backend.** `shared/src/lib/edge.ts` is the only code that calls a function. It sends the contract number, sets timeouts, classifies every failure and parses the answer with a tolerant schema ([Data](data.md)).
- **The server's numbers.** Amounts are integer cents from the server, printed by one shared formatter ([Data: money](data-money.md)).
- **Old apps are handled.** The server can refuse an outdated app with `update_app`, and the app updates its JavaScript the same day ([Surviving a backend that changes daily](surviving-backend-changes.md)).
- **Config comes from `eas.json`.** Every local command reads the public config of a build profile of its app's `eas.json` through `scripts/with-env.mjs`.
- **Sign-out is never a network accident.** A session refresh that Auth answers with a 5xx or a 429 counts as a network failure, so it never signs a guest out (`shared/src/lib/supabase.ts`).
- **Updates never interrupt a task.** A downloaded update applies on a cold start, or after 30 minutes away with no task open.
- **Crash reports** go to Sentry only when the build has a DSN, and carry no personal data ([Environments, builds, release](environments-builds-release.md)).
- **Push** for a reservation carries the place name and the state, never an amount.
- **Delete account** is reachable in the app, from Me › Settings (App Store guideline 5.1.1(v)); Mesita has Share Mesita there too.
- **The place lists' search** (Mesita's Buy Credits, Pay Bill and Gift Credits) lists Google-only places under the Mesita ones with a "Not on Mesita" mark and no button (`consumer-places-suggest` in fast mode, one Google session per typed search).
- **PDF and Drive menus** show inside the Menu tab in a web view: a Drive menu through its `/preview` page, a PDF directly on iPhone and through Google's embedded viewer on Android. Only when that frame fails does the in-app browser open (`features/place/screens/menu-viewer.tsx`).

## The look

The phone sets the guest look and the web copies it: drawn headers and bottom bar, Inter on white and grey, colour only where it means an action ([Design system](design-system.md)). The place screen matches the web's shared place screen detail for detail, and a script checks it ([The place screen](place-screen.md), [Token parity](token-parity.md)).
