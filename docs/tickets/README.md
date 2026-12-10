# Tickets

Every ticket stands on exactly one step of its flow and shows that step as **one coloured status box at the right of its row** (MESITA-5279, Pato 2026-11-30: "all tickets must display one status"). Five ticket types: Reservations, Visits, Vouchers, Gifts, Bids. Each has a fixed list of statuses, and no status exists outside the catalog (MESITA-5538): `packages/place-profile/src/lib/ticket-catalog.ts`, with a byte-identical copy for the Edge Functions at `supabase/supabase/functions/_shared/tickets/catalog.ts` (`deno task sync-shared` writes it; `sync-shared:check` and `_shared/guards/ticket-catalog-twin.test.ts` refuse drift). The guest's screens read the catalog and define no status word or colour of their own (MESITA-5580). Phone: `lib/ticket-status.ts`, `components/status-box.tsx`, `features/settings/hub.ts`, `features/reservations/status.ts`, and the gift, visit and credit pages (`features/settings/gift.ts`, `visit.ts`, `credit.ts`) draw the same box as their rows, on the catalog copied to `src/generated/shared/lib/ticket-catalog.ts` by `deno task sync-shared`.

## Topics

- [The catalog](the-catalog.md)
- [Visit cancel reasons](visit-cancel-reasons.md)
- [Monitor and admin tickets](monitor-tickets.md)
- [The five colours](the-five-colours.md)
- [What the screens show](what-the-screens-show.md)
- [1. Visit (paying a bill)](visit.md)
- [2. Voucher (buying credits)](voucher.md)
- [3. Gift (sending credits to a friend)](gift.md)
- [4. Reservation](reservation.md)
- [5. Bid (a guest bids for credits)](bid.md)
- [Rules](rules.md)
