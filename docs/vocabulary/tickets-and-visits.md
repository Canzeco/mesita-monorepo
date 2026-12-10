# Tickets and visits

- **ticket** — one reservation, visit, voucher purchase or gift, shown with exactly one coloured status ([Tickets](../tickets/README.md)). Me › Tickets reads **Visits · Vouchers · Bids · Gifts** (Bids with the `bids` flag on); reservations are on Bookings
- **visit** — a guest physically at the place: a bill at the table through Pay Bill, which ends **Completed** (paid) or **Cancelled** (ended without payment, with its reason). It records the place's own bill, never a Mesita charge. A profile view is **never a visit**
- **bill** — what the waiter types for a visit, with the tip (`pay_bills`; `service-bill-*`, `consumer-bill-*`). The four steps are **QR · Bill · Payment · Receipt**: the guest shows a QR, the waiter scans it and sends the bill, the guest taps **Pay** or **Not my bill**, the waiter taps **Receive**. A bill ends ten minutes after it opens
- **checkout** — one Pay Bill run, in limits and copy: a guest opens at most the checkouts an hour Mesita sets, a place 300; a place where Pay Bill does not work reads "No checkout here". Business › Payments holds the Pay Bill switch
- **waiter page** — `service.mesita.ai` (`apps/web-service`, the `service-*` EFs), opened by scanning the guest's QR with any phone. No app, no sign-in and no code: the scan names the place
- **waiter code** — gone (MESITA-5464, then MESITA-6304): no checkout asks for one and a bill names no waiter
- **Views** (the Business page) — a place's online numbers, **Views · Likes · Shares**, beside **Visits**, the walk-ins. A share is a guest sharing the place or copying its link
- **view · like** — a member opening a place's profile is a **view**; hearting it is a **like**. The guest reads them as **Mesita Views** and **Mesita Likes** on the place's Stats card; Business reads "Liked your place" and a **Liked** customers column; the Enrich trigger is "Enrich after N views"
