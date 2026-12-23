# Sign-in

Sign-in is how a person becomes a known guest in the Mesita phone app. There are three ways in, Apple, Google or a code texted to a phone, and no email or password for guests. Supabase Auth does the signing in and holds the session; Mesita then runs a second step, `consumer-phone-signin`, that makes the guest's `consumers` row and says whether they have finished onboarding. A new guest answers four short questions (first name, sex, year of birth, optional Instagram) before the app opens. The phone app has no guest mode: signed out, it shows only the sign-in page. On the web a guest signs in on one page only, a place's visits card, with Google or a phone code ([The guest's page](../rewards/guest-page.md)). Browsing without an account is the guest web's ([Guest web](../guest-web/README.md)).

The phone code is the part Mesita runs itself. Auth makes and checks the code; its Send SMS hook, the Edge Function `webhook-auth-sms-send`, hands the code to Twilio, records each text's delivery, and guards against abuse with a country list and per-number and daily limits. Nobody is asked to add a number later; only a guarantor signing a contract verifies one inside the app ([The phone number](phone-number.md)).

The code lives in `apps/mobile/shared/src/features/auth/` (the sign-in screens, `session.ts`, the gate model), `apps/mobile/shared/src/features/identity/screens/onboarding-screen.tsx`, `supabase/supabase/functions/consumer-phone-signin/`, `webhook-auth-sms-send`, `webhook-twilio-sms-status` and `_shared/consumers/sign-in-code.ts`. The guest account itself is [Consumers](../consumers/README.md); the Business and Admin doors are [Business app](../business-app/README.md) and [Admins](../admins/README.md).

## Topics

- [The ways in](ways-in.md)
- [Onboarding](onboarding.md)
- [Signed out, sessions and sign out](signed-out-and-sessions.md)
- [The phone number](phone-number.md)
- [The sign-in text message](text-message.md)
- [Where a code may go, and how many](code-limits.md)
