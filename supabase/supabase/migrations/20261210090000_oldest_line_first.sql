-- MESITA-5590 (Genesis A2, point 1; build tasks 1 and 3) — a spend repays the
-- place's OLDEST credit line first, and each ledger entry names the line it
-- drew on or repaid.
--
-- Before: the chain was computed, never stored (MESITA-5409):
-- used_i = clamp(outstanding − Σ earlier lines, 0, local_i). What is owed
-- filled the oldest line, so a spend emptied the NEWEST line first.
--
-- Now:
--   * public.wallet_entry_lines links a ledger entry (wallet_entries) to the
--     line or lines it moved, with the amount per line: positive = drew on
--     the line, negative = repaid it. A link names a line and an amount,
--     never a purchase's cost.
--   * An entry that adds credit draws on the oldest live line with room; an
--     entry that removes credit repays the oldest line with a balance (an
--     ended line that is still owed included). The links are written by a
--     trigger on wallet_entries, in the entry's own transaction and under
--     the place's lock (the one wallet_open_purchase takes), so no writer
--     can skip it and two entries at once cannot read the same balance.
--   * What no line can hold (credit beyond every live line, or at a place
--     with no line) is a link with no line, so an entry's links always sum
--     to its amount.
--   * A gift (gift_out · gift_in · gift_back) moves credit between two
--     guests: the place owes the same, so it names no line.
--   * place_credit_line_chain answers each live line's use from the links.
--     What the place owes beyond them (a buy still being paid, a gift not
--     yet opened, what an ended line still holds) shows on the oldest live
--     line with room, where its entry will draw. Σ used = the place's
--     outstanding, up to the limit. Same signature: its callers do not move.
--   * Backfill: every entry so far is replayed in time order (created_at,
--     id) against the lines that are live today, so Σ links = Σ entries per
--     place. The migration RAISEs when one entry's links do not sum to it.
--
-- The limit and the buy's gate (place_credit_limit, wallet_place_outstanding,
-- wallet_open_purchase) do not change.
--
-- Safe on live data: additive (one table, two functions, one trigger; the
-- chain is replaced in place). CREATE TRIGGER holds wallet_entries against
-- writes until the backfill commits, so no entry falls between the two.
-- Idempotent: an entry that has links is never linked again.
--
-- Rollback: drop trigger wallet_entries_link_lines on public.wallet_entries;
-- restore place_credit_line_chain from 20261202060000_credit_lines.sql; then
-- drop the two internal functions and public.wallet_entry_lines. The links
-- are derived: this file's backfill writes them again from the ledger.

-- ━━━ 1. The link ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.wallet_entry_lines (
  id           bigint generated always as identity primary key,
  entry_id     uuid not null references public.wallet_entries(id) on delete cascade,
  -- Null: the part no line could hold.
  line_id      uuid references public.place_credit_lines(id) on delete restrict,
  amount_cents integer not null check (amount_cents <> 0),
  created_at   timestamptz not null default now(),
  constraint wallet_entry_lines_once unique nulls not distinct (entry_id, line_id)
);
create index if not exists wallet_entry_lines_line_idx
  on public.wallet_entry_lines (line_id) include (amount_cents);

alter table public.wallet_entry_lines enable row level security;
revoke all on table public.wallet_entry_lines from public, anon, authenticated;
grant all on table public.wallet_entry_lines to service_role;
comment on table public.wallet_entry_lines is
  'MESITA-5590: the credit line or lines a ledger entry (wallet_entries) drew on (amount_cents > 0) or repaid (< 0). An entry''s links sum to its amount; line_id null is the part no line could hold. Gift entries have none. A line''s balance is the sum of its links. Written only by the trigger wallet_entries_link_lines, in the entry''s transaction. RLS on, no policy: Edge Functions only.';

-- ━━━ 2. Oldest first, both ways ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function internal.wallet_entry_link_lines(p_entry public.wallet_entries)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  r record;
begin
  -- A gift moves credit between two guests; the place owes the same.
  if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
    return;
  end if;
  -- One entry at a time per place, and never while a buy reads the limit.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_entry.place_id::text, 0));
  if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
    return;
  end if;

  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live line with room.
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.place_id = p_entry.place_id
         and l.livemode = p_entry.livemode
         and l.currency = upper(p_entry.currency)
         and l.status = 'approved'
         and l.ended_at is null
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, greatest(r.room_cents, 0));
      if v_take > 0 then
        insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
    end if;
  else
    -- A spend or a reversal: the oldest line that is owed, ended or not.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.place_id = p_entry.place_id
         and l.livemode = p_entry.livemode
         and l.currency = upper(p_entry.currency)
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;
revoke all on function internal.wallet_entry_link_lines(public.wallet_entries) from public, anon, authenticated;
comment on function internal.wallet_entry_link_lines(public.wallet_entries) is
  'MESITA-5590: writes one ledger entry''s links (wallet_entry_lines) under the place''s lock (wallet_purchase_cap, the buy''s): credit added draws on the oldest live line with room (signed_at, id), credit removed repays the oldest line that is owed, ended or not; the part no line can hold is a link with no line. Gift entries write none; an entry that has links is left alone. Called by the trigger wallet_entries_link_lines and by the backfill.';

create or replace function internal.wallet_entries_link_lines()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform internal.wallet_entry_link_lines(new);
  return null;
end;
$function$;
revoke all on function internal.wallet_entries_link_lines() from public, anon, authenticated;
comment on function internal.wallet_entries_link_lines() is
  'MESITA-5590: after each wallet_entries insert, names the credit line or lines the entry drew on or repaid (internal.wallet_entry_link_lines), in the same transaction.';

drop trigger if exists wallet_entries_link_lines on public.wallet_entries;
create trigger wallet_entries_link_lines
  after insert on public.wallet_entries
  for each row execute function internal.wallet_entries_link_lines();

-- ━━━ 3. The chain reads the links ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_credit_line_chain(p_place_id uuid, p_livemode boolean)
 returns table (line_id uuid, seq integer, local_cents bigint, used_cents bigint, remaining_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with live as (
    select l.id, l.signed_at, l.local_cents::bigint as local_cents,
           least(greatest(coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0), 0),
                 l.local_cents)::bigint as drawn_cents
      from public.place_credit_lines_live(p_place_id, p_livemode) l
  ),
  ordered as (
    select v.id, v.local_cents, v.drawn_cents,
           (row_number() over w)::integer as seq,
           coalesce(sum(v.local_cents - v.drawn_cents) over (w rows between unbounded preceding and 1 preceding), 0)::bigint as room_before_cents,
           coalesce(sum(v.drawn_cents) over (w rows between unbounded preceding and 1 preceding), 0)::bigint as drawn_before_cents
      from live v
    window w as (order by v.signed_at, v.id)
  ),
  -- What the place owes beyond its live lines' links: a buy still being paid,
  -- a gift not yet opened, what an ended line still holds.
  rest as (
    select (greatest(public.wallet_place_outstanding(p_place_id, lower(p.currency), p_livemode)::bigint, 0)
            - coalesce((select sum(v.drawn_cents) from live v), 0))::bigint as cents
      from public.places p where p.id = p_place_id
  ),
  levels as (
    select o.id, o.seq, o.local_cents,
           (case when r.cents >= 0
                 then o.drawn_cents + least(greatest(r.cents - o.room_before_cents, 0), o.local_cents - o.drawn_cents)
                 else o.drawn_cents - least(greatest(-r.cents - o.drawn_before_cents, 0), o.drawn_cents)
            end)::bigint as used_cents
      from ordered o cross join rest r
  )
  select v.id, v.seq, v.local_cents, v.used_cents, v.local_cents - v.used_cents
    from levels v
   order by v.seq;
$function$;
revoke all on function public.place_credit_line_chain(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_credit_line_chain(uuid, boolean) to service_role;
comment on function public.place_credit_line_chain(uuid, boolean) is
  'MESITA-5409/5590: the live lines oldest first, each with what it holds: the sum of its links (wallet_entry_lines), so credit issued fills the oldest line with room and a spend repays the oldest line that is owed. What the place owes beyond those links (a buy still being paid, a gift not yet opened, an ended line''s balance) shows on the oldest line with room. Σ used_cents = wallet_place_outstanding, up to the limit. Service role only.';

-- ━━━ 4. Backfill: replay the ledger in time order ━━━━━━━━━━━━━━━━━━━━━━━━━

do $backfill$
declare
  e public.wallet_entries;
  v_bad integer;
begin
  for e in
    select w.*
      from public.wallet_entries w
     where w.kind not in ('gift_out', 'gift_in', 'gift_back')
       and not exists (select 1 from public.wallet_entry_lines k where k.entry_id = w.id)
     order by w.created_at, w.id
  loop
    perform internal.wallet_entry_link_lines(e);
  end loop;

  select count(*) into v_bad
    from public.wallet_entries w
   where w.kind not in ('gift_out', 'gift_in', 'gift_back')
     and w.amount_cents <> coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.entry_id = w.id), 0);
  if v_bad > 0 then
    raise exception 'MESITA-5590: % ledger entries whose links do not sum to the entry', v_bad;
  end if;
end $backfill$;
