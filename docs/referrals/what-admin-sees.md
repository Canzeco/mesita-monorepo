# What Admin sees

**The console has no Referrals page** (Pato, 2026-12-17, MESITA-7269): People › Referrals (`/partners`) and Payouts › Referrals (`/payouts/referrals`) left with the program. The functions below stay, and no page calls them; bringing Referrals back means a page for them again. Everything below is what they answer.

## Listing referrers

`admin-partners-list` answers every referrer, newest first, with:

- the guest's name and whether Stripe can pay their bank account (Bank account ready, No bank account);
- each code with its status, expiry and purchase count;
- per currency, what buyers paid and the commission kept;
- per currency, the money by where it stands: clearing, on hold, needs bank account, ready to pay, problem, on its way, paid, owed back;
- each referrer's commissions, each with its state.

**Commission kept** is every commission less what was taken back. The money by state is the same read the referrer's phone shows (`commission-ledger.ts`; [The commission](commission.md)). Only this server's Stripe mode counts. It pays nobody: `admin-payouts-pay` with `page: referrals` does ([Payouts](../admins/payouts.md)).

## Ending a code

`admin-partner-code-deactivate` takes `{ code_id }`. It ends a live code at that moment (`deactivated_by = 'admin'`), writes one `admin_operator_events` row, and answers `already: true` for a code already off. From then on the check answers `not_found` for that code, and the referrer can generate a new one.

## Money issues

The nightly money check lists two referral problems in Admin › Money issues: money owed to a referrer that no payout can send (`partner_commission_held`), and a debt that cannot come off a payout because everything still to be paid is in another currency (`partner_debt_other_currency`). See [Taking a commission back](taking-a-commission-back.md).

## Code

Both functions sit behind the admin door; their logic is `_shared/partners/admin.ts`. `partner_codes` has two writers: that module, and the daily roll, which only moves `expires_at` and `renewed_at`.
