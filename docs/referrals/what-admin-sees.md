# What Admin sees

Mesita's staff see every referrer on one admin page and can end a code. Everything else about the program runs on its own; the whole program is switched on and off with `genesis_partners`. The page itself is described with the rest of the console in [Admins](../admins/credit-lines-and-people.md).

## Admin › People › Referrals

The page (route `/partners`) reads `admin-partners-list`: every referrer, newest first, with:

- the guest's name and the Stripe status;
- each code with its status, expiry and purchase count;
- per currency, what buyers paid, the commission kept and what was transferred;
- each referrer's commissions.

**Commission kept** is pending and transferred commissions less what was taken back, the same rule as the referrer's own Purchases total. **Transferred** is each transferred commission less a debt netted out of it and less what Stripe reversed. Only this server's Stripe mode counts.

## Deactivate

**Deactivate** calls `admin-partner-code-deactivate` with `{ code_id }`. It ends a live code at that moment (`deactivated_by = 'admin'`), writes one `admin_operator_events` row, and answers `already: true` for a code already off. From then on the check answers `not_found` for that code, and the referrer can generate a new one.

## Money issues

The nightly money check lists three referral problems in Admin › Money issues: a commission held for a referrer who left (`partner_commission_held`), a take-back stuck for more than 24 hours (`partner_take_back_stuck`), and a debt that cannot be netted because later commissions are in another currency (`partner_debt_other_currency`). See [The commission](commission.md) and [Taking a commission back](taking-a-commission-back.md).

## Code

Both functions sit behind the admin door; their logic is `_shared/partners/admin.ts`. `partner_codes` has two writers: that module, and the daily roll, which only moves `expires_at` and `renewed_at`.
