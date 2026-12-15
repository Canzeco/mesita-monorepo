# Mesita Service, the waiter's page

Mesita Service is the waiter's side of Pay Bill: a web page at service.mesita.ai, built from `apps/web-service`. There is nothing to download and no sign-in: the owner pairs the waiter's phone once (it opens `/pair/<token>` from the QR Business shows), then the waiter scans a guest's Pay Bill QR with that phone's camera and the page opens on that guest's bill. An unpaired phone reads "This phone isn't paired with this place". It only calls `service-*` Edge Functions, and every rule and peso on it is the server's. Its home page says what it is for: scan a guest's Mesita QR to send their bill.

The page is hidden from search engines, light, and speaks the waiter's language, picked from the browser (en, es-MX, pt-BR; `browserLanguage` in `src/i18n/languages.ts`). Bill, Tip, Payment and the ticket-status words stay English.

## The routes

- **`/pair/<token>`** (`src/app/pair/[token]/page.tsx`): the owner's pairing QR lands here. The page calls `service-phone-pair` on load and keeps the place's key in localStorage (`src/lib/waiter-phone.ts`); it says which place the phone is paired with ([Paired waiter phones](the-waiters-side.md#paired-waiter-phones)).
- **`/pay/<token>`** (`src/app/pay/[token]/page.tsx`): the scan lands here. On load the page signs in with the QR (`service-sign-in`, [The waiter's key and cancel](the-waiters-side.md)) and opens the bill (`service-bill-open`), then shows one screen with the guest's photo and first name: "Yes, this is my guest" or "Not this guest". Yes opens the keypad: Bill, Tip and Send bill (`service-bill-send`; the keypad logic is `src/lib/waiter-pad.ts`). The typed amounts are kept in the tab as a draft, so a reload loses nothing. The staff key lives in the tab's sessionStorage only.
- **`/bill/<id>`** (`src/app/bill/[id]/`: `BillScreen.tsx` draws it, `useBillSession.ts` holds its reads, sign-in and calls, `BillTicket.tsx` the ticket's guest and lines): the bill after it is sent, drawn by its state:
  - sent: what to collect, Guest paid me (Receive), Edit and Cancel; the bill, the credit it uses and the tip sit behind Why?;
  - declined: the guest sent it back; fix and send again;
  - accepted: the guest paid; Receive;
  - confirming: the payment is going through; no ✕ and no clock;
  - a card bill (`tender` card): "Paid by card", nothing to collect, no Receive ([Paying by card through Mesita](paying-by-card.md));
  - paid: the green receipt and Done, which closes the page; another guest scans their own QR;
  - cancelled or expired: the full red "Checkout ended" page with why, "nothing was charged", a line to scan the guest's QR again, and Send again.

  Receive, its undo and the ✕ with a reason go through `service-bill-close`; every read is `service-bill-get`. Without a valid scan token any door answers 403 `scan_needed` and the page signs in again by the bill.
- **`/proof/<token>`** (`service-proof-get`): a payment proof. It shows the amount, when it was paid, the ticket, the place and a clock ticking from the server's time. Mark as seen stamps it once (`service-proof-seen-mark`); a proof already seen leads with "Already seen" in the warning tone. If another phone marked it between this page's load and the tap, the door answers `already: true` with the first stamp and the page shows Already seen with that time, not a green Seen. Nothing there says who paid.

The ticket's 10-minute clock is the server's; the page counts it (`TicketClock.tsx`). It joins the bill's Realtime topic when the read names one, re-reads on every change, and reads once every 5 s as the safety net and heartbeat ([Live screens and silence](live-screens.md)). The waiter never reads the guest's balance. The flow and the money are [How a bill is paid](pay-is-waiter-led.md).

## Not here, by decision

A waiter's account, name or code; a waiter charging a card; a staff payments list. Do not rebuild them.

## Deploys

Vercel project `mesita-web-service` (Root Directory `apps/web-service`) at service.mesita.ai, built from `main` only. Its `ignoreCommand` skips a commit that changes nothing under `apps/web-service` or `packages/place-profile`, so changing one of its environment variables needs a commit there. Env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.

## Files

`src/app/` (the four routes and the home, `layout.tsx`), `src/components/BillEntry.tsx` (`GuestCheck`, the keypad, the step bar), `src/components/TicketClock.tsx` (the clock, `CancelPicker`, `ReconnectingLine`, the modal helpers), `src/lib/bill-api.ts` (the waiter's doors and the tab's keeps), `src/lib/bill-live.ts` (Realtime), `src/lib/visit-api.ts` (`post`, the one fetch, and the proof's doors), `src/lib/waiter-phone.ts` (pairings), `src/lib/waiter-pad.ts` (the keypad's amounts), `src/i18n/` (catalogs `locales/en.json`, `es-MX.json`, `pt-BR.json`; `words.ts`).
