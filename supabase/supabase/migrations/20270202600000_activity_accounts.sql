-- MESITA-7160 — Business Activity: every row names the Commerce account and
-- the Stripe account it belongs to, and survives a terminated account.
--
-- Nothing was lost so far: the lists filter by place, never by account. But no
-- list said which account a row belongs to, and payouts were read only on the
-- place's current Stripe account, so a replaced one, or a new Commerce account
-- the owner has not confirmed Stripe on yet, took the old payouts off the page.
--
--   place_activity_accounts  the account of each row of one page. A money row
--                            that stores it (MESITA-7123) answers its own. The
--                            rest (a bill nobody paid, a bid, a gift's Stripe
--                            account) is read from two histories that never
--                            change: when each Commerce account opened, and when
--                            each Stripe account took the last one's place. So
--                            rows written before today answer too: no column is
--                            added to a money table and no money row is written.
--   place_payout_accounts    every Stripe account whose payouts the place's
--                            owner may read, and the Commerce accounts each one
--                            charged for.
--   payout_owner_id          the last real owner behind the place's Stripe
--                            account. commerce_account_open empties owner_id so
--                            the owner confirms Stripe again; their payouts
--                            stay theirs to read. A new owner still never reads
--                            a former owner's (MESITA-7108).
--
-- Additive: one column, filled from owner_id on the rows that exist.
--
-- Rollback: drop the two public functions and the two internal readers,
--           re-create place_payment_accounts_owner_rule and
--           place_payment_accounts_archive (20270201190000) as they were, drop
--           the column.

-- ── Whose payouts ──────────────────────────────────────────────────────────

alter table public.place_payment_accounts add column payout_owner_id uuid;
comment on column public.place_payment_accounts.payout_owner_id is
  'MESITA-7160: the last real owner who connected or confirmed this account, so whose its payouts are to read. owner_id, except while a new Commerce account waits for the owner to confirm Stripe (owner_id is the nil id then). Kept by place_payment_accounts_owner_rule; a value written here is ignored.';

create or replace function internal.place_payment_accounts_owner_rule()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_owner uuid := internal.place_owner(new.place_id);
begin
  if tg_op = 'INSERT' and new.owner_id is null then
    new.owner_id := v_owner;
  end if;
  -- MESITA-7160: the nil id (commerce_account_open) is nobody; the payouts
  -- stay with the owner before it.
  if new.owner_id is distinct from '00000000-0000-0000-0000-000000000000'::uuid then
    new.payout_owner_id := new.owner_id;
  elsif tg_op = 'UPDATE' then
    new.payout_owner_id := old.payout_owner_id;
  else
    new.payout_owner_id := new.owner_id;
  end if;
  new.owner_confirmed := new.owner_id is not distinct from v_owner;
  new.charges_enabled := new.stripe_charges_enabled and new.owner_confirmed;
  return new;
end;
$function$;

-- The trigger fills the column; nothing else about a row changes.
update public.place_payment_accounts
   set payout_owner_id = owner_id
 where owner_id is distinct from '00000000-0000-0000-0000-000000000000'::uuid;

create or replace function internal.place_payment_accounts_archive()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  insert into public.place_payment_accounts_other
    (stripe_account_id, place_id, livemode, status, owner_id, connected_by, account_country, created_at,
     archived_at, archived_by, archive_reason)
  -- MESITA-7160: the last real owner, never the nil id, so an account replaced
  -- while a new Commerce account waited for Stripe still says whose it was.
  values (old.stripe_account_id, old.place_id, old.livemode, 'archived', old.payout_owner_id, old.connected_by,
          old.account_country, old.created_at, now(), new.connected_by,
          case when old.livemode is distinct from new.livemode then 'other_mode' else 'replaced' end)
  -- One that comes back and is replaced again (a Stripe mode flipped twice).
  on conflict (stripe_account_id) do update
    set status = 'archived', owner_id = excluded.owner_id, connected_by = excluded.connected_by,
        archived_at = excluded.archived_at, archived_by = excluded.archived_by, archive_reason = excluded.archive_reason;
  return null;
end;
$function$;

-- ── The account at a moment ────────────────────────────────────────────────

create or replace function internal.commerce_account_at(p_place_id uuid, p_at timestamptz)
 returns uuid
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select a.id from public.commerce_accounts a
   where a.place_id = p_place_id and a.opened_at <= p_at
   order by a.number desc limit 1;
$function$;
revoke all on function internal.commerce_account_at(uuid, timestamptz) from public, anon, authenticated;
comment on function internal.commerce_account_at(uuid, timestamptz) is
  'MESITA-7160: the place''s Commerce account at a moment: the last one opened by then, terminated since or not. Null before the first. For a row that stores no account.';

create or replace function internal.place_stripe_account_at(p_place_id uuid, p_livemode boolean, p_at timestamptz)
 returns text
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  -- Each account served until the next one took its place (archived_at); the
  -- current one still serves.
  select case when x.created_at <= p_at then x.stripe_account_id end
    from (select o.stripe_account_id, o.created_at, o.archived_at as until
            from public.place_payment_accounts_other o
           where o.place_id = p_place_id and o.livemode = p_livemode
             and o.status = 'archived' and o.archive_reason <> 'not_finished' and o.archived_at > p_at
          union all
          select c.stripe_account_id, c.created_at, 'infinity'::timestamptz
            from public.place_payment_accounts c
           where c.place_id = p_place_id and c.livemode = p_livemode) x
   order by x.until limit 1;
$function$;
revoke all on function internal.place_stripe_account_at(uuid, boolean, timestamptz) from public, anon, authenticated;
comment on function internal.place_stripe_account_at(uuid, boolean, timestamptz) is
  'MESITA-7160: the place''s Stripe account at a moment in one Stripe mode, or null when it had none yet. For a row no card paid.';

-- ── One page of Activity ───────────────────────────────────────────────────

create or replace function public.place_activity_accounts(p_place_id uuid, p_kind text, p_ids uuid[])
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if p_kind not in ('visits', 'vouchers', 'gifts', 'payments', 'credits', 'bids') then
    raise exception 'place_activity_accounts: kind must be visits, vouchers, gifts, payments, credits or bids';
  end if;
  return (
    with src as (
      -- A bill: its payment's accounts, the paid one first, then a card's.
      select b.id, b.livemode, b.created_at, p.commerce_account_id, p.stripe_account_id
        from public.pay_bills b
        left join lateral (
          select w.commerce_account_id, w.stripe_account_id
            from public.wallet_payments w
           where w.bill_id = b.id
           order by (w.paid_at is null), (w.stripe_account_id is null), w.created_at desc, w.id
           limit 1) p on true
       where p_kind = 'visits' and b.place_id = p_place_id and b.id = any (p_ids)
      union all
      select v.id, v.livemode, v.created_at, v.commerce_account_id, v.stripe_account_id
        from public.wallet_purchases v
       where p_kind = 'vouchers' and v.place_id = p_place_id and v.id = any (p_ids)
      union all
      select w.id, w.livemode, w.created_at, w.commerce_account_id, w.stripe_account_id
        from public.wallet_payments w
       where p_kind = 'payments' and w.place_id = p_place_id and w.id = any (p_ids)
      union all
      select e.id, e.livemode, e.created_at, e.commerce_account_id, coalesce(v.stripe_account_id, w.stripe_account_id)
        from public.wallet_entries e
        left join public.wallet_purchases v on v.id = e.purchase_id
        left join public.wallet_payments w on w.id = e.payment_id
       where p_kind = 'credits' and e.place_id = p_place_id and e.id = any (p_ids)
      union all
      select g.id, g.livemode, g.created_at, g.commerce_account_id, null
        from public.wallet_gifts g
       where p_kind = 'gifts' and g.place_id = p_place_id and g.id = any (p_ids)
      union all
      -- A bid this place won: its purchase's. Any other: the accounts this
      -- place had when the guest sent it.
      select b.id, b.livemode, b.created_at, v.commerce_account_id, v.stripe_account_id
        from public.wallet_bids b
        join public.wallet_bid_places s on s.bid_id = b.id and s.place_id = p_place_id
        left join public.wallet_purchases v on v.id = b.purchase_id and v.place_id = p_place_id
       where p_kind = 'bids' and b.id = any (p_ids)
    ), named as (
      select s.id, a.id as account_id, a.number,
             coalesce(s.stripe_account_id, internal.place_stripe_account_at(p_place_id, s.livemode, s.created_at)) as stripe_account_id
        from src s
        left join public.commerce_accounts a
          on a.id = coalesce(s.commerce_account_id, internal.commerce_account_at(p_place_id, s.created_at))
    )
    select jsonb_build_object(
      'count', (select count(*)::int from public.commerce_accounts a where a.place_id = p_place_id),
      'rows', coalesce(jsonb_object_agg(n.id, jsonb_build_object(
                'id', n.account_id, 'number', n.number, 'stripe_account_id', n.stripe_account_id))
              filter (where n.account_id is not null or n.stripe_account_id is not null), '{}'::jsonb))
      from named n);
end;
$function$;
revoke all on function public.place_activity_accounts(uuid, text, uuid[]) from public, anon, authenticated;
grant execute on function public.place_activity_accounts(uuid, text, uuid[]) to service_role;
comment on function public.place_activity_accounts(uuid, text, uuid[]) is
  'MESITA-7160: the Commerce account and the Stripe account of each Activity row at one place (visits, vouchers, gifts, payments, credits, bids): {count, rows: {id: {id, number, stripe_account_id}}}. count is how many Commerce accounts the place has had. A row with neither account is left out. Service role only.';

-- ── The place's payouts ────────────────────────────────────────────────────

create or replace function public.place_payout_accounts(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with stripe as (
    select c.stripe_account_id, 'infinity'::timestamptz as until
      from public.place_payment_accounts c
     where c.place_id = p_place_id and c.livemode = p_livemode
       and c.payout_owner_id is not distinct from internal.place_owner(p_place_id)
    union all
    select o.stripe_account_id, o.archived_at
      from public.place_payment_accounts_other o
     where o.place_id = p_place_id and o.livemode = p_livemode
       and o.status = 'archived' and o.archive_reason <> 'not_finished'
       and o.owner_id is not distinct from internal.place_owner(p_place_id)
  ), charged as (
    select x.stripe_account_id, x.commerce_account_id, min(x.paid_at) as since
      from (select v.stripe_account_id, v.commerce_account_id, v.paid_at from public.wallet_purchases v
             where v.place_id = p_place_id and v.livemode = p_livemode and v.paid_at is not null
            union all
            select w.stripe_account_id, w.commerce_account_id, w.paid_at from public.wallet_payments w
             where w.place_id = p_place_id and w.livemode = p_livemode and w.paid_at is not null) x
     where x.stripe_account_id is not null
     group by x.stripe_account_id, x.commerce_account_id
  )
  select jsonb_build_object(
    'count', (select count(*)::int from public.commerce_accounts a where a.place_id = p_place_id),
    'stripe', coalesce((select jsonb_agg(jsonb_build_object(
        'stripe_account_id', s.stripe_account_id,
        -- The Commerce accounts it charged for, each since its first charge; one
        -- that charged nothing here answers every account, since it opened.
        'commerce', coalesce(
          (select jsonb_agg(jsonb_build_object('id', a.id, 'number', a.number, 'since', c.since) order by a.number)
             from charged c join public.commerce_accounts a on a.id = c.commerce_account_id
            where c.stripe_account_id = s.stripe_account_id),
          (select jsonb_agg(jsonb_build_object('id', a.id, 'number', a.number, 'since', a.opened_at) order by a.number)
             from public.commerce_accounts a where a.place_id = p_place_id),
          '[]'::jsonb)) order by s.until desc, s.stripe_account_id)
      from stripe s), '[]'::jsonb));
$function$;
revoke all on function public.place_payout_accounts(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_payout_accounts(uuid, boolean) to service_role;
comment on function public.place_payout_accounts(uuid, boolean) is
  'MESITA-7160: the Stripe accounts whose payouts the place''s owner of now may read, the current one first, each with the Commerce accounts it charged for: {count, stripe: [{stripe_account_id, commerce: [{id, number, since}]}]}. Never one a former owner connected (MESITA-7108), nor one whose setup never finished. Service role only.';
