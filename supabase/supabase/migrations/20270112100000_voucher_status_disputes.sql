-- MESITA-5643 (Pato, 2026-12-04, Genesis F point 17): a voucher's status is
-- true about the money. The SQL copy of the catalog's voucherTicketStatus
-- (_shared/tickets/catalog.ts) follows the catalog's two new answers, so
-- Business › Monitor says what the admin read and the wallet read say:
--
--   1. A `paid` purchase whose dispute is lost reads Disputed, never
--      Completed or Paid, bonus pending: the bank took the money and the
--      credit is not taken back yet (the refund RPC threw, or the charge
--      matched no purchase). Once the reversal is written the row is no
--      longer `paid` and reads Refunded.
--   2. An open dispute wins on every purchase that still holds money, not
--      only on `paid`: a purchase refunded in part (`partly_refunded`, or
--      `needs_review` after payment) reads Disputed until the bank decides.
--      They are the purchases a dispute holds credit on (MESITA-5578). A
--      whole refund still outranks a dispute.
--
-- Only this helper changes. place_monitor_list calls it by name and already
-- sends `amount_cents` and `refunded_cents`, which is all the Monitor needs to
-- say a part refund's part; its body is untouched. Same signature, same
-- grants (create or replace keeps them); the grants are restated so the file
-- stands alone. pgTAP (ticket_status.test.sql) pins the new lines and
-- _shared/guards/ticket-status-sql.test.ts holds them to the catalog.
--
-- No table changes: nothing here touches a stored row. Safe to run twice.

create or replace function public.ticket_voucher_status(
  p_status text, p_dispute_status text, p_paid_at timestamptz, p_bonus_available_at timestamptz,
  p_now timestamptz)
returns text language sql immutable set search_path = public as $$
  select case
    when p_status in ('opening', 'open') then 'processing'
    when p_status in ('failed', 'expired') then 'failed'
    when p_status = 'refunded' then 'refunded'
    when p_status = 'needs_review' and p_paid_at is null then 'processing'
    when p_status in ('partly_refunded', 'needs_review') then case
      when p_dispute_status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review')
        then 'disputed'
      else 'refunded'
    end
    when p_status = 'paid' then case
      when p_dispute_status in ('warning_needs_response', 'warning_under_review', 'needs_response', 'under_review', 'lost')
        then 'disputed'
      when p_bonus_available_at is not null and p_bonus_available_at > p_now then 'paid_bonus_pending'
      else 'completed'
    end
  end
$$;

revoke all on function public.ticket_voucher_status(text, text, timestamptz, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.ticket_voucher_status(text, text, timestamptz, timestamptz, timestamptz) to service_role;
