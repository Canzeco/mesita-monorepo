# Onboarding

Onboarding is the owner's path from the sign-in page to a guest buying credit at their place. It has eleven stops. One of them can wait on a person at Mesita (a claim checked by hand) and one waits on Stripe. Every screen on the way names its next action, and every waiting state says what Mesita does meanwhile. This file is the map; the stops are told in [Sign-in](sign-in.md), [Finding and adding a place](finding-and-adding-a-place.md), [Onboarding: the claim](onboarding-claim.md) and [Onboarding: Commerce](onboarding-payments.md).

## The eleven stops

| # | Stop | Where | Waits on |
|---|---|---|---|
| 1 | Sign in with Google | `/` | the owner |
| 2 | Routed by who you are | `/auth/post-signin` | nothing |
| 2b | Name your organization, once (MESITA-7552) | `/welcome` | the owner |
| 3 | Find your place | `/places` | the owner |
| 4 | Add it, if Mesita lacks it | dialog over `/places` | the owner |
| 5 | Prove it's yours | claim dialog or `/claim/<id>` | the owner, or Mesita by hand |
| 6 | Look over the profile | `/places/<id>/profile` | the owner |
| 7 | Accept the terms | Commerce, step 1 | the owner |
| 8 | Connect Stripe | Commerce, step 2 | Stripe |
| 9 | Request a balance limit, and Mesita approves it | Commerce, steps 3 and 4 | the owner, then Mesita |
| 10 | Turn the vouchers on | Commerce › Payments | the owner |

**Two strips.** The claim (stop 5, its dialog and its page) shows one strip of three steps, Sign in · Find your place · Prove it's yours, at the third (`components/claim/OnboardingSteps.tsx`): the done ones grey with a green tick, the current pill ink. Stops 7 to 9 are Commerce's own card of four steps: Accept the terms, Connect Stripe, Request your balance limit, Mesita approves ([Onboarding: Commerce](onboarding-payments.md)). Between them, the claim's success panel offers **Set up payments**.

**Onboarded.** A place is onboarded once it has held a live balance limit, even one ended since (`ever_approved_line`; `placeOnboarded` in `src/lib/onboarding.ts`). Until then Commerce › Account shows the steps and Payments is locked; after, Payments shows the switches and Account the accounts. It is one-way, and an unreadable answer counts as onboarded so a failed read never hides the switches. The facts behind the steps come from `business-place-get` as `onboarding`, each true, false or null when its read failed, derived from the rows on every read and never stored (`_shared/business/onboarding-state.ts`):

- `stripe_ready`: the place's Stripe account charges in the payments mode (`place_payment_accounts`).
- `credit_account_signed`: a live `loyalty_cards_contracts` row at the current terms version, in the place's open [Commerce account](../credit-lines/commerce-accounts.md).
- `has_approved_line`: a live approved line of the open Commerce account, in this mode and the place's currency (`place_credit_lines_live`).
- `ever_approved_line`: any line ever approved in this mode and currency, in any of the place's Commerce accounts (`place_credit_lines`).

**Words.** Every sentence on these screens comes from the business catalogs in English and Spanish (Mexico). Buttons, menu words and box titles stay English.

## Rough spots

Known gaps in the path as it stands:

**Missing next steps**

- After the claim, a later visit to Profile does not say what comes next. The only pointer to money is the blue **Activate** box on the menu's Commerce row.
- With one place, every later sign-in lands on the place's first page (Bids, or Customers while the `bids` flag is off), never on the step still open.
- A claim checked by hand sends nothing when Mesita approves or rejects it. The owner has to come back and look at Places.
- Back from Stripe with the account still in review, the page asks the owner to reload; nothing checks again by itself.
- A voucher can be switched On with no live balance limit (a new Commerce account starts without one), and then sells nothing.

**No way back**

- The add dialog cannot be closed while a place is being added, and an added place stays on Mesita even if the owner never claims it.
- Accepting the terms fixes the place's currency, with no undo.

**Trust and safety**

- While the `claim_calls_live` flag is off, the claim code is always 123456, so any Google account can become the owner of any unclaimed place that has a phone on its listing. Turning the flag on (a migration on `app_config.feature_flags`) ends it.

**Words**

- A first visit with no saved language is always in English, and buttons and box titles stay English in every language.
