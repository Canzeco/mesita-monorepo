# Connecting Stripe

A guest becomes a partner by generating a code or by connecting Stripe, both on Me › Referrals; either one writes the `partners` row (`ensurePartner`; a guest with no `consumers` row answers 409 `no_profile`). The rules live in `_shared/partners/connect.ts`, the one module that writes `partners`. A partner only receives money, so the connected account is lighter than a place's:

| Setting | Value | Why |
| --- | --- | --- |
| Country | MX | the program runs in Mexico, and Stripe moves a transfer only to an account in the platform's region |
| Business type | individual | a partner is a person |
| Capabilities | `transfers` only, never `card_payments` | the account takes no payments |
| Service agreement | full | Stripe offers only the full agreement for MX accounts |
| Controller | Express dashboard, Stripe collects the requirements, Mesita pays Stripe's fees and bears the account's losses | the posture Stripe recommends for separate charges and transfers |

**What Stripe asks the partner**: before anything moves, the legal first and last name as in the RFC, a website or social profile URL, acceptance of Stripe's terms and a bank account (CLABE); by MX\$10,000 transferred, date of birth, home address and the RFC. Stripe's hosted onboarding asks for all of it; Mesita stores none of it.

**`consumer-partner-onboarding-start`** takes `{ return_url }`, an https address on [mesita.ai](http://mesita.ai) or a subdomain. The first call creates the guest's `partners` row and the connected account; every call answers a fresh onboarding link for that same account, returning with `?stripe=return` or `?stripe=refresh`. One account per partner and Stripe mode: the create carries an idempotency key, a second tap while the first is still talking to Stripe waits and asks once more, and before any create the accounts made since the partner joined are searched for one marked with this partner, so a create whose row write failed is found and never doubled. An account made in the other Stripe mode is replaced. A partner who left answers 409 `partner_deactivated`; no payments key answers 503 `stripe_off`; a Stripe failure answers 502 `stripe`. The test guest is refused at the door.

**`consumer-partner-get`** answers the signed-in guest only: `partner` (a partners row that has not left), `deactivated` (the partner left the program), `stripe_status` and `partner_code` (the live code with `expires_at`, else the newest one with `status` `expired` or `deactivated` and `ended_at`; null when there never was one).

| Status | Meaning |
| --- | --- |
| `none` | no account yet, or one from the other Stripe mode |
| `onboarding` | an account Stripe cannot pay out to yet |
| `ready` | the account's `transfers` capability is active and payouts are enabled (`partners.payouts_ready`) |

An account still onboarding is re-read from Stripe on each read; if that read fails, the stored state is answered. The Connect webhook (`webhook-stripe-event`) also hears `account.updated` for partner accounts and sets `payouts_ready` from what Stripe says now; a place's account keeps its own handling and never touches `partners`.
