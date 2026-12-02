-- MESITA-5422 — a Prepay bought from the bill re-prices the bill at once.
--
-- The live run found it: a guest with MX$300 of credit gets a MX$1,000 bill
-- (MX$800 to pay the waiter), buys the MX$1,000 Prepay from the bill's box,
-- and the credit lands. But the bill's stored quote only changes when a side
-- taps (pay_bill_accept or pay_bill_receive re-quote and refuse once), so
-- both screens kept "MX$800" and the guest's button read "Pay MX$800" while
-- MX$100 (the tip) was all that was left. The first tap was refused with
-- "The bill changed".
--
-- pay_bill_requote re-prices the guest's live, sent bill at that place the
-- same way pay_bill_accept does (same locks, same quote, version + 1, the
-- waiter's half of the handshake cleared because the amount moved). Nothing
-- changes when the quote is the same. consumer-web-get-voucher-purchase calls
-- it when a Prepay reads paid; consumer-web-cancel-voucher when it answers
-- credited. Service role only.

create or replace function public.pay_bill_requote(
  p_consumer_id uuid, p_place_id uuid, p_now timestamptz default now())
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  b public.pay_bills;
  q jsonb;
  n integer := 0;
begin
  if not exists (
    select 1 from public.pay_bills
     where consumer_id = p_consumer_id and place_id = p_place_id and status = 'sent') then
    return 0;
  end if;
  perform public.pay_guest_lock(p_consumer_id);
  perform public.wallet_lock(p_consumer_id, p_place_id);
  for b in
    select * from public.pay_bills
     where consumer_id = p_consumer_id and place_id = p_place_id and status = 'sent'
       and ended_by is null and left_by is null and not not_mine and deadline_at > p_now
     for update
  loop
    q := public.pay_bill_quote(b.consumer_id, b.place_id, b.currency, b.livemode, b.bill_cents, b.tip_cents, p_now);
    if q is distinct from b.quote then
      update public.pay_bills set quote = q, version = b.version + 1, updated_at = p_now,
             received_version = null, received_at = null, received_key_hash = null, received_waiter_id = null
       where id = b.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$function$;
revoke all on function public.pay_bill_requote(uuid, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.pay_bill_requote(uuid, uuid, timestamptz) to service_role;
