-- MESITA-5786: a refund or a dispute on a purchase paid with a partner code
-- takes the commission back. Pato, 2026-12-04 (Genesis I3, point 20): "If a
-- payment is disputed or reversed, reverse the transfer if the partner's
-- balance allows it, and otherwise deduct it from their next commissions."
--
-- _shared/partners/commission.ts does the Stripe side (the transfer reversal,
-- the transfer of a commission less what the partner owes); this migration
-- keeps the numbers on the row and does the one step that must be atomic
-- across rows, the netting:
--
--   taken_back_cents   how much of this commission is taken back: all of it
--                      for a full refund or a dispute, 30% of the refunded
--                      amount (half up) for a part refund. Never more than
--                      commission_cents.
--   reversed_cents     of it, what a Stripe transfer reversal took back from
--                      the partner's account.
--   owed_back_cents    of it, what could not be reversed (the partner's
--                      balance did not cover it, or it was paid out of a
--                      debt rather than a transfer) and comes off the
--                      partner's next commissions.
--   recovered_cents    of owed_back_cents, what later commissions recovered.
--   netted_cents       on a commission being transferred: the debt taken out
--                      of it before its transfer (null until its transfer is
--                      first tried). Its transfer moves commission_cents less
--                      netted_cents, never a negative amount; a commission a
--                      debt consumed whole reads transferred with no transfer.
--   netted_from        which debt rows that netting recovered, and how much
--                      of each ({commission id: cents}), so it can be given
--                      back exactly if the commission is voided or restated
--                      before its transfer.
--   working_until      a lease: whoever moves money for this row (its
--                      transfer, its reversal) holds it, so a webhook and the
--                      cron never post twice for one row.
--
--   partner_commission_net(id)    takes the partner's outstanding debts (same
--       mode and currency, oldest first) out of a pending commission, once:
--       recovered_cents grows on each debt row, netted_cents and netted_from
--       are written on the commission, all in one transaction under row
--       locks. A second call answers the first call's number.
--   partner_commission_unnet(id)  gives a pending commission's netting back
--       to the debts it recovered (before a void or a restatement).
--
-- A debt row's status follows its numbers: taken back in full and still owing
-- reads owed_back, taken back in full and settled reads reversed, taken back
-- in part reads transferred (the commission it keeps is commission_cents less
-- taken_back_cents).
--
-- Additive and idempotent: new columns with defaults (every live row reads
-- nothing taken back), the transferred check widened to allow the no-transfer
-- commission a debt consumed, two new functions for service_role only.

alter table public.partner_commissions
  add column if not exists taken_back_cents integer not null default 0,
  add column if not exists reversed_cents integer not null default 0,
  add column if not exists owed_back_cents integer not null default 0,
  add column if not exists recovered_cents integer not null default 0,
  add column if not exists netted_cents integer,
  add column if not exists netted_from jsonb,
  add column if not exists working_until timestamptz;

alter table public.partner_commissions drop constraint if exists partner_commissions_clawback_chk;
alter table public.partner_commissions add constraint partner_commissions_clawback_chk check (
  taken_back_cents >= 0 and taken_back_cents <= commission_cents
  and reversed_cents >= 0 and owed_back_cents >= 0
  and reversed_cents + owed_back_cents <= taken_back_cents
  and recovered_cents >= 0 and recovered_cents <= owed_back_cents
  and (netted_cents is null or (netted_cents >= 0 and netted_cents <= commission_cents))
);

-- A transferred commission names its transfer, unless a debt consumed it
-- whole (nothing left to transfer).
alter table public.partner_commissions drop constraint if exists partner_commissions_transferred_has_transfer_chk;
alter table public.partner_commissions add constraint partner_commissions_transferred_has_transfer_chk
  check (status <> 'transferred' or stripe_transfer_id is not null or coalesce(netted_cents = commission_cents, false));

create index if not exists partner_commissions_owed_idx
  on public.partner_commissions (partner_id, created_at)
  where owed_back_cents > recovered_cents;

comment on column public.partner_commissions.taken_back_cents is
  'MESITA-5786 How much of this commission was taken back after a refund or a dispute: all of it for a full refund or a dispute, 30% of the refunded amount (half up) for a part refund. reversed_cents + owed_back_cents once settled.';
comment on column public.partner_commissions.reversed_cents is
  'MESITA-5786 Of taken_back_cents, what Stripe transfer reversals took back from the partner''s account.';
comment on column public.partner_commissions.owed_back_cents is
  'MESITA-5786 Of taken_back_cents, what could not be reversed and comes off the partner''s next commissions (partner_commission_net).';
comment on column public.partner_commissions.recovered_cents is
  'MESITA-5786 Of owed_back_cents, what later commissions recovered. The partner still owes owed_back_cents - recovered_cents.';
comment on column public.partner_commissions.netted_cents is
  'MESITA-5786 The debt taken out of this commission before its transfer (null until its transfer is first tried). The transfer moves commission_cents - netted_cents.';
comment on column public.partner_commissions.netted_from is
  'MESITA-5786 Which debt rows netted_cents recovered: {commission id: cents}.';
comment on column public.partner_commissions.working_until is
  'MESITA-5786 Lease of the runner moving money for this row (its transfer or reversal); free when null or past.';

-- ── The status a row's numbers give ────────────────────────────────────────

-- A take-back not settled yet (reversed + owed short of taken_back: a Stripe
-- failure the cron retries) keeps the status it had.
create or replace function public.partner_commission_status_after(
  p_status text, p_commission integer, p_taken_back integer, p_reversed integer, p_owed integer, p_recovered integer
) returns text
language sql
immutable
set search_path = ''
as $function$
  select case
    when p_status not in ('transferred', 'owed_back', 'reversed') then p_status
    when p_reversed + p_owed < p_taken_back then p_status
    when p_taken_back < p_commission or p_commission = 0 then 'transferred'
    when p_owed > p_recovered then 'owed_back'
    else 'reversed'
  end;
$function$;

revoke all on function public.partner_commission_status_after(text, integer, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.partner_commission_status_after(text, integer, integer, integer, integer, integer) to service_role;

-- ── Netting ────────────────────────────────────────────────────────────────

create or replace function public.partner_commission_net(p_commission uuid)
returns integer
language plpgsql
set search_path = ''
as $function$
declare
  r public.partner_commissions;
  d record;
  v_left integer;
  v_take integer;
  v_total integer := 0;
  v_from jsonb := '{}'::jsonb;
begin
  select * into r from public.partner_commissions where id = p_commission for update;
  if not found then
    raise exception 'partner_commission_net: commission % not found', p_commission;
  end if;
  if r.netted_cents is not null then
    return r.netted_cents;
  end if;
  if r.status <> 'pending' then
    return 0;
  end if;

  v_left := r.commission_cents;
  for d in
    select c.id, c.owed_back_cents - c.recovered_cents as outstanding
      from public.partner_commissions c
     where c.partner_id = r.partner_id
       and c.livemode = r.livemode
       and c.currency = r.currency
       and c.id <> r.id
       and c.owed_back_cents > c.recovered_cents
     order by c.created_at, c.id
     for update
  loop
    exit when v_left <= 0;
    v_take := least(v_left, d.outstanding);
    update public.partner_commissions
       set recovered_cents = recovered_cents + v_take,
           status = public.partner_commission_status_after(status, commission_cents, taken_back_cents, reversed_cents, owed_back_cents, recovered_cents + v_take),
           reversed_at = case
             when public.partner_commission_status_after(status, commission_cents, taken_back_cents, reversed_cents, owed_back_cents, recovered_cents + v_take) = 'reversed'
               then coalesce(reversed_at, now())
             else reversed_at
           end,
           updated_at = now()
     where id = d.id;
    v_from := v_from || jsonb_build_object(d.id::text, v_take);
    v_total := v_total + v_take;
    v_left := v_left - v_take;
  end loop;

  update public.partner_commissions
     set netted_cents = v_total,
         netted_from = case when v_total > 0 then v_from else null end,
         updated_at = now()
   where id = r.id;
  return v_total;
end;
$function$;

revoke all on function public.partner_commission_net(uuid) from public, anon, authenticated;
grant execute on function public.partner_commission_net(uuid) to service_role;

create or replace function public.partner_commission_unnet(p_commission uuid)
returns integer
language plpgsql
set search_path = ''
as $function$
declare
  r public.partner_commissions;
  d record;
  v_give integer;
begin
  select * into r from public.partner_commissions where id = p_commission for update;
  if not found then
    raise exception 'partner_commission_unnet: commission % not found', p_commission;
  end if;
  if r.status <> 'pending' or r.netted_cents is null then
    return 0;
  end if;

  -- The same lock order as partner_commission_net: oldest debt first.
  for d in
    select c.id
      from public.partner_commissions c
     where r.netted_from is not null
       and c.id::text in (select jsonb_object_keys(r.netted_from))
     order by c.created_at, c.id
     for update
  loop
    v_give := least((r.netted_from ->> d.id::text)::integer,
                    (select recovered_cents from public.partner_commissions where id = d.id));
    update public.partner_commissions
       set recovered_cents = recovered_cents - v_give,
           status = public.partner_commission_status_after(status, commission_cents, taken_back_cents, reversed_cents, owed_back_cents, recovered_cents - v_give),
           updated_at = now()
     where id = d.id;
  end loop;

  update public.partner_commissions
     set netted_cents = null, netted_from = null, updated_at = now()
   where id = r.id;
  return r.netted_cents;
end;
$function$;

revoke all on function public.partner_commission_unnet(uuid) from public, anon, authenticated;
grant execute on function public.partner_commission_unnet(uuid) to service_role;
