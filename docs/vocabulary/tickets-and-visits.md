# Tickets and visits

The words for a guest at the table and for the record each money event leaves. A **visit** is a guest at the place paying a **bill**; a **ticket** is the one card, with one coloured status, that a visit, a voucher purchase, a bid or a gift leaves. The statuses and colours are in [Tickets](../tickets/README.md), paying at the table in [Pay bill](../pay-bill/README.md).

- **ticket** — one visit, voucher purchase, bid, gift or reservation, shown with exactly one coloured status from one catalog (`packages/place-profile/src/lib/ticket-catalog.ts`). Me › Tickets reads **All · Vouchers · Bids · Visits · Gifts · Reservations** (Bids with the `bids` flag on). Ticket status words stay English in every language.
- **visit** — a guest physically at the place, paying a bill through Pay Bill. It ends **Completed** (paid) or **Cancelled** (ended without payment, with its reason). It records the place's own bill, never a Mesita charge. A profile view is **never a visit**.
- **bill** — what the waiter types for a visit, with the tip (`pay_bills`; the `service-bill-*` and `consumer-bill-*` functions). Four steps: **QR · Bill · Payment · Receipt**. The guest shows a QR, the waiter scans it and sends the bill, the guest taps **Pay** or **Not my bill**, and the waiter taps **Receive**. A bill has one clock: it ends ten minutes after it opens.
- **QR** — the guest's live code on Pay › Pay Bill. Scanning it is the waiter's only key: it names the place and opens the bill (`service-sign-in`).
- **waiter page** — `service.mesita.ai` (`apps/web-service`, the `service-*` functions), opened by scanning the guest's QR with a waiter phone the owner paired once (MESITA-6780). No app, no sign-in, no code.
- **Views** (the Mesita Business page) — a place's online numbers, **Views · Likes · Shares**, beside **Visits**, the walk-ins. A share is a guest sharing the place or copying its link.
- **view · like** — a signed-in member opening a place's profile is a **view**; hearting it is a **like**. The guest reads them as **Mesita Views** and **Mesita Likes** on the place's stats; Mesita Business marks a like **Liked** in its Views log and in a **Liked** customers column.
