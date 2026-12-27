-- MESITA-8062: Mesita Mini's server (docs/future/mesita-mini.md).
--
-- Mini shows a guest their own places and no other. WHICH PLACES ARE A
-- GUEST'S OWN is decided here and nowhere else: guest_own_places answers each
-- one with its reasons. The list (consumer-my-places-list), whether a card can
-- be removed, the remove door (guest_own_place_remove) and which notices reach
-- a Mini install all read it.
--
-- A push token may also say it is Mini's.
--
-- Rollback: drop the three functions once no deployed function calls them;
-- delete the 'mini' tokens and put the old CHECK back.

-- The first thing that keeps a place in the list, as the refusal the guest
-- reads; null when only a pin or an unfilled visits card holds it there. What
-- is still moving comes before what is only history.
create function public.guest_own_place_kept(p_reasons text[])
returns text language sql immutable
set search_path = 'pg_catalog', 'public', 'pg_temp'
as $$
  select case
    when 'open_bill' = any (p_reasons) then 'open_bill'
    when 'purchase_open' = any (p_reasons) then 'purchase_open'
    when 'bid_open' = any (p_reasons) then 'bid_open'
    when 'reservation_coming' = any (p_reasons) then 'reservation_coming'
    when 'refund_owed' = any (p_reasons) then 'refund_owed'
    when 'card_owed' = any (p_reasons) then 'card_owed'
    when p_reasons <@ array['added', 'visits_card'] then null
    else 'has_history'
  end;
$$;
revoke all on function public.guest_own_place_kept(text[]) from public, anon, authenticated;
grant execute on function public.guest_own_place_kept(text[]) to service_role;
comment on function public.guest_own_place_kept(text[]) is
  'Why a guest''s own place cannot be removed (has_history · card_owed · open_bill · purchase_open · refund_owed · bid_open · reservation_coming), or null when it can (MESITA-8062).';

create function public.guest_own_places(p_consumer_id uuid, p_livemode boolean, p_place_id uuid default null)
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
    -- Credit locked by an ended Merchant account, until its money reached the guest.
    select a.place_id, 'refund_owed', max(f.created_at) from public.commerce_refunds f
      join public.commerce_accounts a on a.id = f.commerce_account_id
      left join public.payouts o on o.id = f.payout_id
     where f.consumer_id = p_consumer_id and f.livemode = p_livemode and f.amount_cents > 0
       and o.status is distinct from 'posted' and (p_place_id is null or a.place_id = p_place_id)
     group by a.place_id
    union all
    select m.place_id, 'visits_card', m.updated_at from public.reward_memberships m
     where m.consumer_id = p_consumer_id and m.left_at is null and (p_place_id is null or m.place_id = p_place_id)
    union all
    -- A full card is owed, also after the guest left it.
    select m.place_id, 'card_owed', m.updated_at from public.reward_memberships m
     where m.consumer_id = p_consumer_id and m.full_at is not null and (p_place_id is null or m.place_id = p_place_id)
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
revoke all on function public.guest_own_places(uuid, boolean, uuid) from public, anon, authenticated;
grant execute on function public.guest_own_places(uuid, boolean, uuid) to service_role;
comment on function public.guest_own_places(uuid, boolean, uuid) is
  'A guest''s own places, each with its reasons: credits · paid_bill · open_bill · purchase_open · bid_open · refund_owed · visits_card · card_owed · added · reservation_coming; kept is why it cannot be removed, or null. The one rule Mesita Mini shows places by (MESITA-8062, docs/future/mesita-mini.md).';

-- Takes a place off the guest's list, or changes nothing. The visits card is
-- left, not deleted: coming back finds the count it had.
create function public.guest_own_place_remove(p_consumer_id uuid, p_place_id uuid, p_livemode boolean)
returns jsonb language plpgsql security definer
set search_path = 'pg_catalog', 'public', 'pg_temp'
as $$
declare
  v_kept text;
begin
  -- Held to the end, so a visit cannot fill the card between the check and the leaving.
  perform 1 from public.reward_memberships
    where place_id = p_place_id and consumer_id = p_consumer_id for update;
  select o.kept into v_kept
    from public.guest_own_places(p_consumer_id, p_livemode, p_place_id) o;
  if v_kept is not null then
    return jsonb_build_object('ok', false, 'code', v_kept);
  end if;
  perform public.reward_leave(p_place_id, p_consumer_id);
  delete from public.wallet_loyalty_cards where consumer_id = p_consumer_id and place_id = p_place_id;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.guest_own_place_remove(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.guest_own_place_remove(uuid, uuid, boolean) to service_role;
comment on function public.guest_own_place_remove(uuid, uuid, boolean) is
  'Removes a place from a guest''s own places (the visits card left, the pin deleted) only when nothing else keeps it there; else answers the code of guest_own_place_kept and writes nothing (MESITA-8062).';

-- ── A push token's app ─────────────────────────────────────────────────────
alter table public.consumer_push_tokens drop constraint consumer_push_tokens_app_known;
alter table public.consumer_push_tokens
  add constraint consumer_push_tokens_app_known check (app in ('consumer', 'business', 'mini'));
comment on column public.consumer_push_tokens.app is
  'Which app registered this install: consumer (Mesita), business (Mesita Business) or mini (Mesita Mini). Guest notices go to consumer, and to mini when they are about one of the guest''s own places; team pushes to business (MESITA-6834, MESITA-8062).';
