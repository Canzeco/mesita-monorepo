-- MESITA-6669: a place has one name, Google's.
--
-- Pato, 2026-12-11: "remove mesita name from everywhere, we only have google
-- name". Since MESITA-2828 places.name was the stored, editable Mesita name
-- (seeded from Google, refined by the Enricher's name door, edited by the
-- owner and the operator). Now nobody writes it: places.name is a copy of
-- place_google.google_name, kept so every reader (guest app, Business, Admin,
-- Search, the agents) keeps reading one column.
--
-- * places.name := google_name on every insert or update of the name; a
--   blank Google name keeps the name the row already has (the NOT NULL and
--   non-blank check stay).
-- * A change to place_google.google_name copies itself into places.name.
-- * Backfill: every place takes its Google name now.

-- ── 1. places.name follows Google ─────────────────────────────────────
create or replace function internal.places_name_fallback()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  new.name := coalesce(
    (select nullif(btrim(g.google_name), '') from public.place_google g where g.place_id = new.id),
    case when tg_op = 'UPDATE' then nullif(btrim(old.name), '') end,
    nullif(btrim(new.name), '')
  );
  return new;
end;
$$;

comment on function internal.places_name_fallback() is
  'MESITA-6669: places.name is Google''s name (place_google.google_name). A blank Google name keeps the last name.';

-- ── 2. A new Google name reaches the place ────────────────────────────
create or replace function internal.place_google_name_to_place()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if nullif(btrim(new.google_name), '') is not null then
    update public.places p
       set name = btrim(new.google_name)
     where p.id = new.place_id
       and p.name is distinct from btrim(new.google_name);
  end if;
  return null;
end;
$$;

drop trigger if exists place_google_name_to_place_trg on public.place_google;
create trigger place_google_name_to_place_trg
  after insert or update of google_name on public.place_google
  for each row execute function internal.place_google_name_to_place();

-- ── 3. Backfill ───────────────────────────────────────────────────────
update public.places p
   set name = btrim(g.google_name)
  from public.place_google g
 where g.place_id = p.id
   and nullif(btrim(g.google_name), '') is not null
   and p.name is distinct from btrim(g.google_name);

comment on column public.places.name is
  'MESITA-6669: the place''s one name, a copy of place_google.google_name kept by triggers. Nobody writes it.';
comment on column public.place_google.google_name is
  'Google''s name for the place, refreshed on every Google read. The only place name: places.name copies it (MESITA-6669).';
