# Staff decide a request

A place's first line needs nobody's decision: it comes with the Commerce agreement ([what the signature brings](sign-the-commerce-agreement.md#what-the-signature-brings)). On Admin › Credit lines staff see every line, can **end** one (a note the owner reads; new sales above the lower limit stop, credit already sold stays honoured) and can **grant** a line of any amount by hand. Deciding requests is built and idle while `credit_requests` is off, because no place can send one ([the plan](../../future/credit-requests.md)); when it is on, approving offers the line to the owner, who accepts it to make it live ([Accept a credit line](accept-a-credit-line.md)), and rejecting needs a reason the owner reads, in the console and by email.

## The page

Admin › Revisions › Activations (`/credit-lines`, read by `admin-credit-lines-list`) has two tabs. Its Credit Lines tab lists Pending first, then Live, then History. A line of a Commerce account that is no longer open is always in History. Each request shows its risk facts, the questionnaire answers, the place's earlier lines and how they were used, and who decided each line and when. The rail row carries a badge with the pending count and the oldest one's age ("3 · oldest 2d"); when that read fails it shows "?", never nothing. The page's admin side is also in [Admins](../admins/credit-lines-and-people.md).

A row's **Details** opens the place's earlier lines: each line's size ("—" for a granted or carried-over line, which has no US-dollar size), its amount in the place's currency, and what it holds now (`place_credit_line_chain`). When the place owes credit that no live line holds (an ended line's balance), one more row reads "Held by no live line" with `unlined_cents`. Used plus that row equals the place's outstanding.

**Guarantor**, in the same Details, appears once a text has asked for one: Signed or Waiting, and for a signature the legal name, verified phone, email, account, version, text hash, time, IP and device. One whose owner's signature no longer stands reads Former.

The page's **All places** tab is where staff close and reopen a place ([Closure](../closure/README.md)), and where they open another Commerce account for a place whose last one is Settled ([Commerce accounts](commerce-accounts.md#opening-another-account)).

## The actions

`admin-credit-line-decide` (super admins only, under the row lock of `admin_decide_credit_line`):

- **Approve** re-checks that the place's Stripe account still charges in the line's mode and that the place's currency is still the line's. The line is not live yet: it adds nothing to the limit until the owner accepts it, and its local amount is fixed at the rate of that day. The page shows it under Live as "Waiting for owner", and its log adds "Accepted by (owner)" once accepted.
- **Reject** requires a note, and the note is what the owner reads.
- **End** requires a note. The limit drops at once; credit already sold stays honoured and new sales above the new limit are refused. Ending an approved line the owner never accepted withdraws the approval.

`admin-credit-line-grant` writes an approved line of any amount in the place's own currency: `fx_source manual`, no US-dollar size, no rate, note required. A granted line is Mesita's own and is accepted when it is granted (the insert trigger `place_credit_lines_born_accepted`), so it is live at once. It copies the fee terms of the place's newest signed line and never moves the place's fee. It is the manual path for anything the catalog does not cover.

Codes on these doors: `not_pending` (only a pending request can be approved or rejected), `not_approved` (only a live line can be ended), `currency_mismatch`, `stripe_not_charging`, `needs_guarantor` (the Commerce agreement asks for a guarantor who has not signed), `commerce_account_terminated` (the line's Commerce account, or the place's last one for a grant, is not open), `note_required`, `bad_amount`, `not_found`.

## How staff decide a request

For when requests are on. The sizes below were written before the Commerce agreement came with US$10,000.

By hand, a few minutes a request, from what the page already shows. The limit itself is the protection.

- **US$1,000.** Approve when Stripe charges, the Commerce agreement is signed, the requester runs the place (a live `place_members` row) and the place is Pulsing (Google reports it operating).
- **US$10,000.** Approve on the first line's record, never on answers alone: guests bought credit there and spent it, no chargebacks, no complaint of credit refused at the table, and at least a month or two on that line. Then one question to the owner by WhatsApp: what the bigger line is for. Needing cash now is a warning sign, because a short-of-cash place selling big vouchers is the likeliest to close owing its guests.
- **US$100,000.** The same as US$10,000, on the US$10,000 line's record: months of guests buying and spending there with nothing refused at the table, and a call with the owner about what the line is for.
- **Reject or wait** for a new place asking for US$10,000 at once, near-zero sales on the first line, or an owner who does not answer.

Not used: financial statements, credit-bureau checks, deposits.

A personal guarantee is part of the plan, not of the decision: once the Commerce agreement text asks for a [guarantor](the-guarantor.md), no line is approved or granted until that person signs, and staff judge the request as above. The text in force asks for none.

## The notice in the console

A decided request is unread until someone who runs the place opens the page that shows it. The stamp is one per line, `place_credit_lines.decision_seen_at`, set through `business-credit-line-seen` (`markDecisionsSeen` stamps the shown decision and every earlier one). Only signed requests raise a notice; a granted, carried-over, withdrawn or ended line does not.

While unread, the menu shows a dot on Commerce, and the page opens with "Mesita approved your credit line of US$1,000." and "Accept it in Commerce to make it live…", or "Mesita didn't approve your request…" with Mesita's reason. The Credit page also shows a rejected request's reason on the lines table and on the Credit line row, and links the signed agreement. Where Mesita staff signed on the owner's behalf, the agreement reads "by Mesita"; a staff email never reaches the console.

## The email

After an approve or a reject commits, `admin-credit-line-decide` emails the address that signed the request (`signed_by_email`) once, through `_shared/admin/credit-line-notify.ts`:

- Approved: subject "Mesita approved your credit line"; the body says "Mesita approved your credit line of US$1,000 for (place)", that it goes live once accepted in Commerce at that day's exchange rate ("about MX$18,000 today" for a place outside US dollars), and links the place's Commerce.
- Rejected: subject "Mesita didn't approve your credit line request"; the body gives the amount, "Mesita's reason: (note)", and a link to Commerce to ask again.

The language follows the line's currency (MXN es-MX, otherwise English); the texts are code defaults (`CREDIT_LINE_EMAIL_TEXTS`). Ending a line sends nothing. A repeated decide answers `not_pending` and sends nothing, and the provider's `Idempotency-Key` is the line id. The send goes through the one sender, `_shared/integrations/email/email.ts` (Resend). With `EMAIL_API_KEY` or `EMAIL_FROM` unset it sends nothing and logs a skip. A failed send logs one `[credit-line-notify]` line and never changes the admin's answer: the decision has already landed.

## After the first line

Business › Commerce shows the onboarding steps until the place has held a live line in its own currency (`ever_approved_line`, in any of its Commerce accounts), then its switches and accounts for good, even if that line later ends. The views are described in [Offers](../offers/README.md) and [Business app](../business-app/README.md).
