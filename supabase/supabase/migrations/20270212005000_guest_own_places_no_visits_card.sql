-- MESITA-8189: a guest's own places stop reading the visits card (Rewards is
-- gone). The rule of 20270211234500, minus visits_card and card_owed.
--
-- A place held only by a visits card stays in the guest's Wallet: it becomes
-- one they added. Runs before the rule changes, so no list loses a place.
--
-- Rollback: put the three functions of 20270211234500 back; the pins stay.

insert into public.wallet_loyalty_cards (consumer_id, place_id, added_at)
  select m.consumer_id, m.place_id, m.updated_at from public.reward_memberships m
   where m.left_at is null or m.full_at is not null
on conflict (consumer_id, place_id) do nothing;

create or replace function public.guest_own_place_kept(p_reasons text[])
returns text language sql immutable
set search_path = 'pg_catalog', 'public', 'pg_temp'
as $$
  select case
    when 'open_bill' = any (p_reasons) then 'open_bill'
    when 'purchase_open' = any (p_reasons) then 'purchase_open'
    when 'bid_open' = any (p_reasons) then 'bid_open'
    when 'reservation_coming' = any (p_reasons) then 'reservation_coming'
    when 'refund_owed' = any (p_reasons) then 'refund_owed'
    when p_reasons <@ array['added'] then null
    else 'has_history'
  end;
$$;
comment on function public.guest_own_place_kept(text[]) is
  'Why a guest''s own place cannot be removed (has_history · open_bill · purchase_open · refund_owed · bid_open · reservation_coming), or null when it can (MESITA-8062, MESITA-8189).';

create or replace function public.guest_own_places(p_consumer_id uuid, p_livemode boolean, p_place_id uuid default null)
returns table (place_id uuid, reasons text[], kept text, last_used_at timestamptz)
language sql stable security definer
set search_path = 'pg_catalog', 'public', 'pg_temp'
as $$
  with r (place_id, reason, at) as (
    -- Credits there, now or ever: a spent gift counts, whatever account held it.
    select e.place_id, 'credits', max(e.created_at) from public.wallet_entries e
     where e.consumer_id = p_consumer_id and e.livemode = p_livemode and (p_place_id is null or e.place_id = p_place_id)
     group by e.place_id
    union all
    select b.place_id, 'paid_bill', max(coalesce(b.paid_at, b.updated_at)) from public.pay_bills b
     where b.consumer_id = p_consumer_id and b.livemode = p_livemode and b.status = 'paid'
       and (p_place_id is null or b.place_id = p_place_id)
     group by b.place_id
    union all
    select b.place_id, 'open_bill', max(b.updated_at) from public.pay_bills b
     where b.consumer_id = p_consumer_id and b.livemode = p_livemode and b.status in ('open', 'sent', 'accepted')
       and (p_place_id is null or b.place_id = p_place_id)
     group by b.place_id
    union all
    -- A payment's own row: paid, or still holding credit (needs_review included).
    select w.place_id, case when w.paid_at is not null then 'paid_bill' else 'open_bill' end, max(w.updated_at)
      from public.wallet_payments w
     where w.consumer_id = p_consumer_id and w.livemode = p_livemode
       and (w.paid_at is not null or w.status in ('opening', 'open', 'needs_review'))
       and (p_place_id is null or w.place_id = p_place_id)
     group by 1, 2
    union all
    -- A purchase Stripe has not answered yet, or one under review.
    select p.place_id, 'purchase_open', max(p.updated_at) from public.wallet_purchases p
     where p.consumer_id = p_consumer_id and p.livemode = p_livemode and p.status in ('opening', 'open', 'needs_review')
       and (p_place_id is null or p.place_id = p_place_id)
     group by p.place_id
    union all
    -- A live bid sent there, unless the place already passed on it.
    select bp.place_id, 'bid_open', max(b.updated_at) from public.wallet_bids b
      join public.wallet_bid_places bp on bp.bid_id = b.id
     where b.consumer_id = p_consumer_id and b.livemode = p_livemode and b.status in ('live', 'accepting')
       and bp.answer is distinct from 'not_now' and (p_place_id is null or bp.place_id = p_place_id)
     group by bp.place_id
    union all
    -- Credit locked by an ended Partner account, until its money reached the guest.
    select a.place_id, 'refund_owed', max(f.created_at) from public.commerce_refunds f
      join public.commerce_accounts a on a.id = f.commerce_account_id
      left join public.payouts o on o.id = f.payout_id
     where f.consumer_id = p_consumer_id and f.livemode = p_livemode and f.amount_cents > 0
       and o.status is distinct from 'posted' and (p_place_id is null or a.place_id = p_place_id)
     group by a.place_id
    union all
    -- Added by hand. It stays when the place turns credits off.
    select c.place_id, 'added', c.added_at from public.wallet_loyalty_cards c
     where c.consumer_id = p_consumer_id and (p_place_id is null or c.place_id = p_place_id)
    union all
    select v.place_id, 'reservation_coming', max(v.updated_at) from public.reservations v
     where v.consumer_id = p_consumer_id and v.status in ('pending', 'confirmed') and v.reserved_at > now()
       and (p_place_id is null or v.place_id = p_place_id)
     group by v.place_id
  )
  select g.place_id, g.reasons, public.guest_own_place_kept(g.reasons), g.at
    from (select r.place_id, array_agg(distinct r.reason order by r.reason) as reasons, max(r.at) as at
            from r group by r.place_id) g
    order by g.at desc, g.place_id;
$$;
comment on function public.guest_own_places(uuid, boolean, uuid) is
  'A guest''s own places, each with its reasons: credits · paid_bill · open_bill · purchase_open · bid_open · refund_owed · added · reservation_coming; kept is why it cannot be removed, or null. The one rule both guest apps show a guest''s places by (MESITA-8062, MESITA-8189, docs/functions/my-places.md).';

-- Takes a place off the guest's list, or changes nothing.
create or replace function public.guest_own_place_remove(p_consumer_id uuid, p_place_id uuid, p_livemode boolean)
returns jsonb language plpgsql security definer
set search_path = 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_kept text;
begin
  select o.kept into v_kept
    from public.guest_own_places(p_consumer_id, p_livemode, p_place_id) o;
  if v_kept is not null then
    return jsonb_build_object('ok', false, 'code', v_kept);
  end if;
  delete from public.wallet_loyalty_cards where consumer_id = p_consumer_id and place_id = p_place_id;
  return jsonb_build_object('ok', true);
end;
$$;
comment on function public.guest_own_place_remove(uuid, uuid, boolean) is
  'Removes a place from a guest''s own places (its pin) only when nothing else keeps it there; else answers the code of guest_own_place_kept and writes nothing (MESITA-8062, MESITA-8189).';
