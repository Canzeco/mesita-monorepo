-- MESITA-6196 (Super Audit): ids that point at a place, a reservation or a
-- signer get their foreign key, a duplicate index goes, and coordinates and
-- star ratings each use one number type.
--
-- Foreign keys (orphan rows cleaned first; the live tables hold none):
--   admin_operator_events.place_id        -> places            ON DELETE SET NULL  (the ledger outlives the place)
--   reservation_call_counters.place_id    -> places            ON DELETE CASCADE   (a counter of a gone place is nothing)
--   loyalty_cards_contracts.signed_by     -> auth.users        ON DELETE RESTRICT  (money: the signer stays)
-- place_open_events.place_id keeps no foreign key on purpose: its history
-- survives a place delete. consumer_push_sends.reservation_id gets none
-- either: MESITA-5723 superseded it with subject_id (a reservation's or a
-- purchase's id) and the column goes once no deployed function writes it.
-- place_credit_lines.signed_by/decided_by/ended_by get none: that table was
-- built with "no foreign keys on the people: the record outlives the account"
-- (20261202060000_credit_lines.sql), keeps each person's email beside the id,
-- and admin_credit_lines_log.test.sql pins a line whose granter is gone.
--
-- A money orphan is not guessed at: the migration refuses and says so.

-- ══════════════════════════════════════════════════════════════════════════
-- Orphans first
-- ══════════════════════════════════════════════════════════════════════════

update public.admin_operator_events e
   set place_id = null
 where e.place_id is not null
   and not exists (select 1 from public.places p where p.id = e.place_id);

delete from public.reservation_call_counters c
 where not exists (select 1 from public.places p where p.id = c.place_id);

do $orphans$
begin
  if exists (
    select 1 from public.loyalty_cards_contracts k
     where not exists (select 1 from auth.users u where u.id = k.signed_by)
  ) then
    raise exception 'loyalty_cards_contracts has a signer that is not in auth.users; resolve the rows by hand';
  end if;
end $orphans$;

-- ══════════════════════════════════════════════════════════════════════════
-- The keys
-- ══════════════════════════════════════════════════════════════════════════

do $keys$
declare
  k record;
begin
  for k in
    select * from (values
      ('admin_operator_events',     'admin_operator_events_place_id_fkey',     'place_id',     'public.places(id)',  'set null'),
      ('reservation_call_counters', 'reservation_call_counters_place_id_fkey', 'place_id',     'public.places(id)',  'cascade'),
      ('loyalty_cards_contracts',   'loyalty_cards_contracts_signed_by_fkey',  'signed_by',    'auth.users(id)',     'restrict')
    ) as v(tbl, conname, col, target, on_delete)
  loop
    if not exists (
      select 1 from pg_constraint
       where conrelid = format('public.%I', k.tbl)::regclass
         and conname = k.conname
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (%I) references %s on delete %s',
        k.tbl, k.conname, k.col, k.target, k.on_delete);
    end if;
  end loop;
end $keys$;

-- A place delete finds its ledger rows by place_id.
create index if not exists admin_operator_events_place_id_idx
  on public.admin_operator_events (place_id)
  where place_id is not null;

-- UNIQUE (place_id, source_url) already answers place_id lookups and the FK.
drop index if exists public.place_media_assets_place_id_idx;

-- ══════════════════════════════════════════════════════════════════════════
-- One number type
-- ══════════════════════════════════════════════════════════════════════════

-- places.lat and places.lng were numeric(9,6); saved_locations and
-- place_activity already hold double precision. No view or generated column
-- reads them; the lat/lng index rebuilds with the column.
do $coords$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'places'
       and column_name in ('lat', 'lng') and data_type = 'numeric'
  ) then
    -- contract-drop-ok: unused no function reads the column's type: every reader gets a JSON number either way
    alter table public.places
      alter column lat type double precision using lat::double precision,
      alter column lng type double precision using lng::double precision;
  end if;

  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'google_review_observations'
       and column_name = 'stars' and data_type = 'double precision'
  ) then
    -- contract-drop-ok: unused no function reads the column's type: every reader gets a JSON number either way
    alter table public.google_review_observations
      alter column stars type numeric(2,1) using round(stars::numeric, 1);
  end if;
end $coords$;

-- ══════════════════════════════════════════════════════════════════════════
-- Postflight
-- ══════════════════════════════════════════════════════════════════════════

do $postflight$
begin
  if (select count(*) from pg_constraint
       where contype = 'f'
         and conname in (
           'admin_operator_events_place_id_fkey', 'reservation_call_counters_place_id_fkey',
           'loyalty_cards_contracts_signed_by_fkey')) <> 3 then
    raise exception 'a foreign key of MESITA-6196 is missing';
  end if;

  if exists (
    select 1 from pg_constraint
     where contype = 'f' and conrelid = 'public.place_open_events'::regclass
       and conkey = array[(select attnum from pg_attribute
                            where attrelid = 'public.place_open_events'::regclass and attname = 'place_id')]
  ) then
    raise exception 'place_open_events.place_id must stay without a foreign key (its history outlives a place)';
  end if;

  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'places'
         and column_name in ('lat', 'lng') and data_type = 'double precision') <> 2 then
    raise exception 'places.lat and places.lng are not double precision';
  end if;
end $postflight$;
