# Connecting Stripe

A referrer is paid through their own Stripe account, connected to Mesita's platform. The account can only receive transfers, never take payments, so it is lighter than a place's account ([Stripe Connect](../stripe-connect/README.md)). Stripe's hosted onboarding collects every personal and bank detail; Mesita stores none of it.

## Becoming a referrer

A guest becomes a referrer by generating a code or by connecting Stripe, both on Me › Referrals, in either order. Either one writes the `partners` row (`ensurePartner`). A guest with no `consumers` row answers 409 `no_profile`. The rules live in `_shared/partners/connect.ts`, the one module that writes `partners`.

## The account Mesita opens

| Setting | Value | Why |
| --- | --- | --- |
| Country | MX | the program runs in Mexico, and Stripe moves a transfer only to an account in the platform's region |
| Business type | individual | a referrer is a person |
| Capabilities | `transfers` only, never `card_payments` | the account takes no payments |
| Service agreement | full | Stripe offers only the full agreement for MX accounts |
| Controller | Express dashboard; Stripe collects the requirements; Mesita pays Stripe's fees and bears the account's losses | the posture Stripe recommends for separate charges and transfers |

**What Stripe asks.** Before anything moves: the legal first and last name as on the RFC, a website or social profile URL, acceptance of Stripe's terms, and a bank account (CLABE). By MX\$10,000 transferred: date of birth, home address and the RFC.

## `consumer-partner-onboarding-start`

It takes `{ return_url }`, an https address on mesita.ai or a subdomain. The first call creates the guest's `partners` row and the connected account. Every call answers a fresh onboarding link for that same account, which returns with `?stripe=return` or `?stripe=refresh`.

- **One account per referrer and Stripe mode.** The create carries an idempotency key. A second tap while the first is still talking to Stripe waits and asks once more. Before any create, the accounts made since the referrer joined are searched for one marked with this referrer, so a create whose row write failed is found and never doubled. An account made in the other Stripe mode is replaced.
- **Refusals.** A referrer who left answers 409 `partner_deactivated`. No payments key answers 503 `stripe_off`. A Stripe failure answers 502 `stripe`. The test guest is refused at the door.

## `consumer-partner-get`

It answers the signed-in guest only:

- `partner`: a `partners` row that has not left;
- `deactivated`: the referrer left the program;
- `stripe_status`: below;
- `partner_code`: the live code with `expires_at`; otherwise the newest one with `status` `expired` or `deactivated` and `ended_at`; null when there never was one.

| `stripe_status` | Meaning |
| --- | --- |
| `none` | no account yet, or only one from the other Stripe mode |
| `onboarding` | an account Stripe cannot pay out to yet |
| `ready` | the account's `transfers` capability is active and payouts are enabled (`partners.payouts_ready`) |

An account still onboarding is re-read from Stripe on each read; if that read fails, the stored state is answered. The Connect webhook (`webhook-stripe-event`) also hears `account.updated` for referrer accounts and sets `payouts_ready` from what Stripe says now. A place's account keeps its own handling and never touches `partners`.
