-- MESITA-5494 (backend refactor 4b, MESITA-5450): a place is one `places` row
-- plus four 1:1 tables, split by writer:
--   places            the place itself: what Mesita, the owner or the operator says
--   place_google      what Google says (refreshed by Google)
--   place_foursquare  what Foursquare says
--   place_enrichment  what the Enricher measured or derived
--   place_settings    the owner's switches (was place_payment_settings)
-- Every column keeps its name. All 295 places are copied and compared, column
-- by column, against the old `profiles` view and `place_profiles` table before
-- anything is renamed; any difference aborts the migration. The old table
-- stays as `place_profiles_5450_backup` (no client grant) until 4d drops it.
--
-- `profiles` and `place_profiles` are views over the new tables with their old
-- columns. Their INSTEAD OF triggers exist only for the minutes between this
-- migration and the redeploy of the functions (the base functions still write
-- through them); 4c drops the triggers, so the views end read-only.

do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
  lock table public.place_profiles, public.places, public.place_payment_settings in access exclusive mode;
end $lock$;

-- The old shapes, to compare against at the end.
create temp table places_5450_old_profiles on commit drop as select * from public.profiles;
create temp table places_5450_old_place_profiles on commit drop as select * from public.place_profiles;
create temp table places_5450_old_settings on commit drop as select * from public.place_payment_settings;

-- ━━━ 1. places takes the place-owned columns ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.places
  add column name text,
  add column lat numeric(9,6),
  add column lng numeric(9,6),
  add column address text,
  add column timezone text,
  add column zone text,
  add column city text,
  add column category text,
  add column category_label text,
  add column price_level smallint,
  add column family_keys text[],
  add column tags text[] not null default '{}'::text[],
  add column phone text,
  add column hours jsonb,
  add column closes_at text,
  add column pitch text,
  add column story text,
  add column description text,
  add column photos text[] not null default '{}'::text[],
  add column profile_photo text,
  add column menus jsonb,
  add column menu_pdf_url text,
  add column menu_pdf_name text,
  add column products jsonb,
  add column website_url text,
  add column instagram_url text,
  add column facebook_url text,
  add column whatsapp_url text,
  add column opentable_url text,
  add column uber_eats_url text,
  add column business_state text,
  add column business_state_at timestamptz,
  add column request_count integer not null default 0;

-- The copy must not stamp updated_at: it is the enrichment's version stamp.
alter table public.places disable trigger places_set_updated_at;

update public.places u set
  name = pp.name, lat = pp.lat, lng = pp.lng, address = pp.address, timezone = pp.timezone,
  zone = pp.zone, city = pp.city, category = pp.category, category_label = pp.category_label,
  price_level = pp.price_level, family_keys = pp.family_keys, tags = pp.tags, phone = pp.phone,
  hours = pp.hours, closes_at = pp.closes_at, pitch = pp.pitch, story = pp.story,
  description = pp.description, photos = pp.photos, profile_photo = pp.profile_photo,
  menus = pp.menus, menu_pdf_url = pp.menu_pdf_url, menu_pdf_name = pp.menu_pdf_name,
  products = pp.products, website_url = pp.website_url, instagram_url = pp.instagram_url,
  facebook_url = pp.facebook_url, whatsapp_url = pp.whatsapp_url, opentable_url = pp.opentable_url,
  uber_eats_url = pp.uber_eats_url, business_state = pp.business_state,
  business_state_at = pp.business_state_at, request_count = pp.request_count,
  -- The profile row was created first, milliseconds earlier: its birth is the place's.
  created_at = pp.created_at,
  -- The profile's stamp is the one an enrichment run compared against; a run
  -- in flight keeps the later of the two so the 6-hour unstick never fires early.
  updated_at = case when u.content_state = 'generating' then greatest(u.updated_at, pp.updated_at) else pp.updated_at end
from public.place_profiles pp
where pp.id = u.id;

alter table public.places enable trigger places_set_updated_at;

-- contract-drop-ok: unused places.name is new in this migration; the base functions insert places only after a place_profiles insert, which the view refuses during the deploy window
alter table public.places
  alter column name set not null,
  add constraint places_name_present check (btrim(name) <> ''::text),
  add constraint places_price_level_check check (price_level >= 1 and price_level <= 4),
  add constraint places_family_keys_valid check (family_keys is null or public.atlas_family_slugs_valid(family_keys)),
  add constraint places_business_state_check check (business_state is null or business_state = any (array['OPERATIONAL', 'CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY'])),
  add constraint places_request_count_nonneg check (request_count >= 0);

create index places_lat_lng_idx on public.places (lat, lng) where lat is not null and lng is not null;

-- ━━━ 2. The four 1:1 tables ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table public.place_google (
  place_id uuid primary key references public.places (id) on delete cascade,
  google_place_id text unique,
  google_name text,
  google_stars_overall numeric(2,1) check (google_stars_overall >= 0 and google_stars_overall <= 5),
  google_review_count integer check (google_review_count >= 0),
  google_reviews jsonb,
  google_types jsonb not null default '[]'::jsonb,
  google_source_types jsonb not null default '[]'::jsonb,
  google_tags text[] not null default '{}'::text[],
  google_address jsonb,
  google_maps_url text,
  popular_times jsonb,
  google_found boolean not null default false
);

create table public.place_foursquare (
  place_id uuid primary key references public.places (id) on delete cascade,
  foursquare_place_id text,
  foursquare_url text,
  foursquare_popularity double precision
    check (foursquare_popularity is null or (foursquare_popularity >= 0 and foursquare_popularity <= 1)),
  foursquare_popularity_at timestamptz,
  foursquare_details jsonb,
  foursquare_details_at timestamptz
);

create table public.place_enrichment (
  place_id uuid primary key references public.places (id) on delete cascade,
  enrichment jsonb not null default jsonb_build_object('functions', '{}'::jsonb, 'highWater', 0, 'blockedAt', null),
  enrichment_sources jsonb,
  source_sync jsonb,
  enriched_at timestamptz,
  embedding extensions.vector(1536),
  embedding_source_text text,
  visiting_hours jsonb,
  -- Was GENERATED from hours and visiting_hours; hours now lives on places,
  -- so two triggers keep it (place_enrichment_visiting_weights, places_hours_visiting_weights).
  visiting_weights double precision[],
  instagram_followers_count integer check (instagram_followers_count >= 0),
  facebook_followers integer check (facebook_followers is null or facebook_followers >= 0),
  instagram_found boolean not null default false,
  facebook_found boolean not null default false
);

insert into public.place_google (
  place_id, google_place_id, google_name, google_stars_overall, google_review_count, google_reviews,
  google_types, google_source_types, google_tags, google_address, google_maps_url, popular_times, google_found
)
select id, google_place_id, google_name, google_stars_overall, google_review_count, google_reviews,
       google_types, google_source_types, google_tags, google_address, google_maps_url, popular_times, google_found
  from public.place_profiles;

insert into public.place_foursquare (
  place_id, foursquare_place_id, foursquare_url, foursquare_popularity, foursquare_popularity_at,
  foursquare_details, foursquare_details_at
)
select id, foursquare_place_id, foursquare_url, foursquare_popularity, foursquare_popularity_at,
       foursquare_details, foursquare_details_at
  from public.place_profiles;

insert into public.place_enrichment (
  place_id, enrichment, enrichment_sources, source_sync, enriched_at, embedding, embedding_source_text,
  visiting_hours, visiting_weights, instagram_followers_count, facebook_followers, instagram_found, facebook_found
)
select id, enrichment, enrichment_sources, source_sync, enriched_at, embedding, embedding_source_text,
       visiting_hours, visiting_weights, instagram_followers_count, facebook_followers, instagram_found, facebook_found
  from public.place_profiles;

create index place_enrichment_embedding_hnsw on public.place_enrichment using hnsw (embedding extensions.vector_cosine_ops);

-- place_settings: the payment switches plus the reservation and pay flags, one row per place.
-- contract-drop-ok: unused the name stays: place_payment_settings is recreated below as a pass-through view with every old column (auto-updatable, so the base functions' reads and writes keep working)
alter table public.place_payment_settings rename to place_settings;
alter index public.place_payment_settings_pkey rename to place_settings_pkey;
alter table public.place_settings rename constraint place_payment_settings_place_id_fkey to place_settings_place_id_fkey;

alter table public.place_settings
  add column reservations_enabled boolean not null default true,
  add column reservation_channel text
    check (reservation_channel is null or reservation_channel = any (array['phone', 'whatsapp', 'instagram', 'web', 'none'])),
  add column reservation_target text,
  add column prepay_enabled boolean not null default false,
  add column payments_enabled boolean not null default false;

-- Every new row has every switch off, so the two guard triggers pass.
insert into public.place_settings (
  place_id, reservations_enabled, reservation_channel, reservation_target, prepay_enabled, payments_enabled
)
select id, reservations_enabled, reservation_channel, reservation_target, prepay_enabled, payments_enabled
  from public.place_profiles
on conflict (place_id) do update set
  reservations_enabled = excluded.reservations_enabled,
  reservation_channel = excluded.reservation_channel,
  reservation_target = excluded.reservation_target,
  prepay_enabled = excluded.prepay_enabled,
  payments_enabled = excluded.payments_enabled;

-- ━━━ 3. The old table steps aside ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Foreign keys that named place_profiles name places (same ids, same cascade).
alter table public.places drop constraint places_place_fk;
alter table public.place_media_assets drop constraint place_media_assets_place_id_fkey,
  add constraint place_media_assets_place_id_fkey foreign key (place_id) references public.places (id) on delete cascade;
alter table public.place_enrichment_events drop constraint place_enrichment_events_place_id_fkey,
  add constraint place_enrichment_events_place_id_fkey foreign key (place_id) references public.places (id) on delete cascade;
alter table public.place_enrichment_runs drop constraint place_enrichment_runs_place_id_fkey,
  add constraint place_enrichment_runs_place_id_fkey foreign key (place_id) references public.places (id) on delete cascade;
alter table public.place_requests drop constraint place_requests_place_id_fkey,
  add constraint place_requests_place_id_fkey foreign key (place_id) references public.places (id) on delete cascade;
alter table public.place_reservation_notes drop constraint place_reservation_notes_place_id_fkey,
  add constraint place_reservation_notes_place_id_fkey foreign key (place_id) references public.places (id) on delete cascade;

drop view public.profiles;

-- contract-drop-ok: unused the name stays: place_profiles is recreated below as a view with every old column, and its INSTEAD OF triggers take the base functions' writes until they redeploy
alter table public.place_profiles rename to place_profiles_5450_backup;
drop trigger place_currency_from_address on public.place_profiles_5450_backup;
drop trigger place_profiles_name_fallback_trg on public.place_profiles_5450_backup;
drop trigger place_profiles_set_updated_at on public.place_profiles_5450_backup;
drop trigger place_profiles_sync_category_label on public.place_profiles_5450_backup;
drop trigger place_profiles_taxonomy_trg on public.place_profiles_5450_backup;
drop trigger pulsing_off_disables_the_place on public.place_profiles_5450_backup;
drop policy place_profiles_select_public_visible on public.place_profiles_5450_backup;
drop index public.place_profiles_embedding_hnsw;
drop index public.place_profiles_lat_lng_idx;
revoke all on table public.place_profiles_5450_backup from public, anon, authenticated;
comment on table public.place_profiles_5450_backup is
  'MESITA-5494: the place_profiles table as it stood before the split, kept read-only until MESITA-5450 4d drops it.';

drop trigger new_place_starts_disabled_when_closed on public.places;
drop function public.new_place_starts_disabled_when_closed();
drop function public.place_profiles_taxonomy();
drop function public.place_profiles_name_fallback();

-- ━━━ 4. Triggers, by the table that holds the column ━━━━━━━━━━━━━━━━━━━━━━━━━

-- updated_at: a request counter bump is not an edit (as on place_profiles).
drop trigger places_set_updated_at on public.places;
create trigger places_set_updated_at before update on public.places
  for each row when (old.request_count is not distinct from new.request_count)
  execute function public.set_updated_at();

-- A blank name follows Google's label (MESITA-2828).
create function public.places_name_fallback()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.name := coalesce(
    nullif(btrim(new.name), ''),
    (select nullif(btrim(g.google_name), '') from public.place_google g where g.place_id = new.id)
  );
  return new;
end;
$$;
create trigger places_name_fallback_trg before insert or update of name on public.places
  for each row execute function public.places_name_fallback();

create trigger places_sync_category_label before insert or update of category on public.places
  for each row execute function public.sync_place_category_label();

-- The Mesita taxonomy on the place: category, tags, families.
create function public.places_taxonomy()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.category is null or btrim(new.category) = '' then
    new.category := 'undefined';
  end if;
  if tg_op = 'INSERT' or new.category is distinct from old.category then
    if not exists (select 1 from public.catalog_membership c where c.slug = new.category)
       and not exists (select 1 from public.place_categories c where c.slug = new.category)
    then
      raise exception 'unknown category %', new.category;
    end if;
  end if;
  if tg_op = 'INSERT' or new.tags is distinct from old.tags then
    if exists (
      select 1
        from unnest(coalesce(new.tags, '{}'::text[])) as tag(slug)
       where not exists (select 1 from public.place_tags pt where pt.slug = tag.slug)
    ) then
      raise exception 'unknown tag';
    end if;
  end if;
  if new.family_keys is not null and cardinality(new.family_keys) = 0 then
    new.family_keys := null;
  end if;
  if tg_op = 'INSERT' or new.family_keys is distinct from old.family_keys then
    if cardinality(new.family_keys) > 7 then
      raise exception 'at most seven families';
    end if;
    if exists (
      select 1 from unnest(coalesce(new.family_keys, '{}'::text[])) as f(slug)
       where f.slug = 'undefined'
          or not exists (select 1 from public.place_families pf where pf.slug = f.slug)
    ) then
      raise exception 'unknown family';
    end if;
  end if;
  return new;
end;
$$;
create trigger places_taxonomy_trg before insert or update on public.places
  for each row execute function public.places_taxonomy();

-- A business Google reports closed is paused (was an AFTER trigger on
-- place_profiles plus new_place_starts_disabled_when_closed on places).
create or replace function public.pulsing_off_disables_the_place()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.business_state in ('CLOSED_TEMPORARILY', 'CLOSED_PERMANENTLY')
     and (tg_op = 'INSERT' or old.business_state is distinct from new.business_state)
     and new.state = 'active' then
    new.state := 'paused';
  end if;
  return new;
end;
$$;
create trigger pulsing_off_disables_the_place before insert or update of business_state on public.places
  for each row execute function public.pulsing_off_disables_the_place();

-- Every place has its four 1:1 rows from birth.
create function public.places_children_init()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.place_google (place_id) values (new.id) on conflict do nothing;
  insert into public.place_foursquare (place_id) values (new.id) on conflict do nothing;
  insert into public.place_enrichment (place_id) values (new.id) on conflict do nothing;
  insert into public.place_settings (place_id) values (new.id) on conflict do nothing;
  return null;
end;
$$;
revoke execute on function public.places_children_init() from public, anon, authenticated;
create trigger places_children_init after insert on public.places
  for each row execute function public.places_children_init();

-- visiting_weights = discovery_visit_weights(hours, visiting_hours), across two tables.
create function public.place_enrichment_visiting_weights()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.visiting_weights := public.discovery_visit_weights(
    (select p.hours from public.places p where p.id = new.place_id),
    new.visiting_hours
  );
  return new;
end;
$$;
create trigger place_enrichment_visiting_weights before insert or update of visiting_hours on public.place_enrichment
  for each row execute function public.place_enrichment_visiting_weights();

create function public.places_hours_visiting_weights()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.hours is distinct from old.hours then
    update public.place_enrichment e
       set visiting_weights = public.discovery_visit_weights(new.hours, e.visiting_hours)
     where e.place_id = new.id;
  end if;
  return null;
end;
$$;
revoke execute on function public.places_hours_visiting_weights() from public, anon, authenticated;
create trigger places_hours_visiting_weights after update of hours on public.places
  for each row execute function public.places_hours_visiting_weights();

-- Google's own types become the Google categories (MESITA-2836).
create function public.place_google_taxonomy()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_types jsonb;
begin
  if tg_op = 'INSERT' or new.google_source_types is distinct from old.google_source_types then
    if jsonb_typeof(new.google_source_types) = 'array'
       and jsonb_array_length(new.google_source_types) > 0 then
      select coalesce(jsonb_agg(t.slug order by t.ord), '[]'::jsonb) into v_types
        from jsonb_array_elements_text(new.google_source_types) with ordinality as t(slug, ord)
       where exists (select 1 from public.catalog_membership c where c.slug = t.slug);
      if jsonb_array_length(v_types) > 0 then
        new.google_types := v_types;
      end if;
    end if;
  end if;
  if tg_op = 'UPDATE' and new.google_types is distinct from old.google_types then
    if exists (
      select 1
        from jsonb_array_elements_text(case when jsonb_typeof(new.google_types) = 'array' then new.google_types else '[]'::jsonb end) as t(slug)
       where not exists (select 1 from public.catalog_membership c where c.slug = t.slug)
    ) then
      raise exception 'unknown google category';
    end if;
  end if;
  return new;
end;
$$;
create trigger place_google_taxonomy_trg before insert or update on public.place_google
  for each row execute function public.place_google_taxonomy();

-- The shown category is the first Google category. Two statements: the label
-- is the Google form ("Fine dining"), written after the category-label sync.
create function public.place_google_category()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_first text;
begin
  if tg_op = 'UPDATE' and new.google_types is not distinct from old.google_types then
    return null;
  end if;
  v_first := case when jsonb_typeof(new.google_types) = 'array' then new.google_types ->> 0 end;
  if v_first is null or not exists (select 1 from public.catalog_membership c where c.slug = v_first) then
    return null;
  end if;
  update public.places set category = v_first
   where id = new.place_id and category is distinct from v_first;
  update public.places
     set category_label = upper(left(replace(v_first, '_', ' '), 1)) || substr(replace(v_first, '_', ' '), 2)
   where id = new.place_id
     and category_label is distinct from upper(left(replace(v_first, '_', ' '), 1)) || substr(replace(v_first, '_', ' '), 2);
  return null;
end;
$$;
revoke execute on function public.place_google_category() from public, anon, authenticated;
create trigger place_google_category after insert or update of google_types, google_source_types on public.place_google
  for each row execute function public.place_google_category();

-- Currency follows the Google address while no money has moved.
create or replace function public.place_currency_from_address()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_currency text := public.currency_for_country(public.place_country_from_address(new.google_address));
begin
  if v_currency is not null and public.place_currency_open(new.place_id) then
    update public.places set currency = v_currency where id = new.place_id and currency is distinct from v_currency;
  end if;
  return new;
end;
$$;
create trigger place_currency_from_address after insert or update of google_address on public.place_google
  for each row execute function public.place_currency_from_address();

-- ━━━ 5. SQL functions that write a place ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_repick_family_keys(p_place uuid, p_before text[], p_after text[], p_run_id text, p_actor uuid, p_source text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_current text[];
  v_sources jsonb;
  v_state public.content_state;
begin
  if p_source is null or p_source not in ('repick-families', 'repick-families-agent') then
    raise exception 'admin_repick_family_keys: unknown source %', p_source using errcode = '22023';
  end if;
  if p_after is null or cardinality(p_after) = 0 then
    raise exception 'admin_repick_family_keys: after must be a non-empty list' using errcode = '22023';
  end if;
  if p_run_id is null or btrim(p_run_id) = '' then
    raise exception 'admin_repick_family_keys: run_id is required' using errcode = '22023';
  end if;

  select p.family_keys, e.enrichment_sources, p.content_state
    into v_current, v_sources, v_state
    from public.places p
    join public.place_enrichment e on e.place_id = p.id
   where p.id = p_place
     for update of p;
  if not found then
    return 'missing';
  end if;

  if jsonb_typeof(v_sources -> 'operator_fields') = 'array'
     and (v_sources -> 'operator_fields') ? 'family_keys' then
    return 'owned';
  end if;
  if v_state = 'generating' then
    return 'generating';
  end if;
  if v_current is distinct from p_before then
    return 'stale';
  end if;

  update public.places set family_keys = p_after where id = p_place;

  insert into public.admin_operator_events (verb, outcome, place_id, actor_user_id, source, detail)
  values (
    'edit', 'succeeded', p_place, p_actor, p_source,
    jsonb_build_object('run_id', p_run_id, 'before', to_jsonb(p_before), 'after', to_jsonb(p_after))
  );

  return 'written';
end;
$$;

create or replace function public.apply_place_request(p_consumer_id uuid, p_place_id uuid)
returns table(inserted boolean, request_count integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
  v_count integer;
begin
  insert into public.place_requests (consumer_id, place_id)
  values (p_consumer_id, p_place_id)
  on conflict (consumer_id, place_id) do nothing;
  get diagnostics n = row_count;

  if n > 0 then
    update public.places
       set request_count = places.request_count + 1
     where id = p_place_id
     returning places.request_count into v_count;
  else
    select p.request_count into v_count
      from public.places p
     where p.id = p_place_id;
  end if;

  inserted := n > 0;
  request_count := coalesce(v_count, 0);
  return next;
end;
$$;

create or replace function public.unstick_enriching_places(older_than interval default '06:00:00'::interval)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  update public.places p
     set content_state = case
           when e.enriched_at is not null then 'ready'::public.content_state
           else 'failed'::public.content_state
         end
    from public.places src
    left join public.place_enrichment e on e.place_id = src.id
   where p.id = src.id
     and p.content_state = 'generating'
     and p.updated_at < now() - older_than;
  get diagnostics v_n = row_count;
  if v_n > 0 then
    raise log 'unstick_enriching_places: % place(s) left enriching longer than % were reset', v_n, older_than;
  end if;
  return v_n;
end;
$$;

create or replace function public.loyalty_cards_contracts_end()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.ended_at is not null and old.ended_at is null
     and coalesce(current_setting('mesita.contract_resign', true), '') <> 'on' then
    update public.place_settings
       set loyalty_cards = false,
           prepayments = false,
           voucher_200 = false, voucher_1000 = false, voucher_5000 = false,
           voucher_welcome = false,
           updated_at = now()
     where place_id = new.place_id;
  end if;
  return new;
end;
$$;

-- ━━━ 6. The old names, as views ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create view public.place_profiles with (security_invoker = true) as
select p.id, p.created_at, p.updated_at, g.google_place_id, p.category, p.price_level, p.lat, p.lng,
       p.address, p.timezone, p.closes_at, p.phone, p.pitch, p.story, p.photos, p.website_url,
       p.instagram_url, p.facebook_url, p.whatsapp_url, p.opentable_url, p.uber_eats_url,
       g.google_maps_url, p.hours, e.embedding, p.description, p.menu_pdf_url, p.tags,
       g.google_stars_overall, g.google_review_count, e.instagram_followers_count, p.menu_pdf_name,
       e.enriched_at, e.enrichment_sources, p.zone, p.city, e.facebook_followers, g.google_reviews,
       p.menus, g.popular_times, p.products, p.category_label, e.embedding_source_text, g.google_name,
       p.name, s.reservation_channel, s.reservation_target, p.business_state, p.business_state_at,
       e.enrichment, p.request_count, p.family_keys, s.reservations_enabled, g.google_found,
       e.instagram_found, e.facebook_found, g.google_address, e.source_sync, g.google_types,
       s.prepay_enabled, s.payments_enabled, g.google_tags, g.google_source_types, p.profile_photo,
       f.foursquare_place_id, f.foursquare_url, f.foursquare_popularity, f.foursquare_popularity_at,
       f.foursquare_details, f.foursquare_details_at, e.visiting_hours, e.visiting_weights
  from public.places p
  join public.place_google g on g.place_id = p.id
  join public.place_foursquare f on f.place_id = p.id
  join public.place_enrichment e on e.place_id = p.id
  join public.place_settings s on s.place_id = p.id;

create view public.profiles with (security_invoker = true) as
select p.id, p.created_at, p.updated_at, g.google_place_id, g.google_types, s.prepay_enabled,
       s.payments_enabled, p.slug, p.name, p.category, p.price_level, p.state, p.lat, p.lng, p.address,
       p.timezone, p.closes_at, p.phone, p.pitch, p.story, p.photos, p.website_url, p.instagram_url,
       p.facebook_url, p.whatsapp_url, p.opentable_url, p.uber_eats_url, g.google_maps_url, p.hours,
       e.embedding, p.description, p.menu_pdf_url, p.tags, g.google_stars_overall, g.google_review_count,
       e.instagram_followers_count, p.currency, p.menu_pdf_name, e.enriched_at, e.enrichment_sources,
       p.zone, p.city, e.facebook_followers, g.google_reviews, p.menus, g.popular_times, p.products,
       p.category_label, p.content_state, e.embedding_source_text, g.google_name, s.reservation_channel,
       s.reservation_target, p.business_state, p.business_state_at, p.request_count,
       public.place_family_keys(p.family_keys, g.google_types, p.category) as family_keys,
       s.reservations_enabled, g.google_address, e.source_sync, g.google_tags, p.boost_tier,
       g.google_source_types, coalesce(p.profile_photo, p.photos[1]) as profile_photo,
       f.foursquare_place_id, f.foursquare_url, f.foursquare_popularity, f.foursquare_popularity_at,
       e.visiting_hours, e.visiting_weights
  from public.places p
  join public.place_google g on g.place_id = p.id
  join public.place_foursquare f on f.place_id = p.id
  join public.place_enrichment e on e.place_id = p.id
  join public.place_settings s on s.place_id = p.id;

create view public.place_payment_settings with (security_invoker = true) as
select place_id, voucher_200, voucher_1000, voucher_5000, voucher_welcome, updated_at, updated_by,
       pay_cards, loyalty_cards, cash_payments, prepayments, stripe_payments, guest_check
  from public.place_settings;

-- Writes through the two place views, for the deploy window only (4c drops these).
create or replace function public.place_view_write(p_id uuid, n jsonb, o jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- category first and alone: the label sync fires on UPDATE OF category.
  if (n ? 'category') and (n ->> 'category') is distinct from (o ->> 'category') then
    update public.places set category = n ->> 'category' where id = p_id;
  end if;
  update public.places p set
    name = coalesce(case when n ? 'name' then n ->> 'name' end, p.name),
    category_label = case when n ? 'category_label' then n ->> 'category_label' else p.category_label end,
    price_level = case when n ? 'price_level' then (n ->> 'price_level')::smallint else p.price_level end,
    lat = case when n ? 'lat' then (n ->> 'lat')::numeric else p.lat end,
    lng = case when n ? 'lng' then (n ->> 'lng')::numeric else p.lng end,
    address = case when n ? 'address' then n ->> 'address' else p.address end,
    timezone = case when n ? 'timezone' then n ->> 'timezone' else p.timezone end,
    closes_at = case when n ? 'closes_at' then n ->> 'closes_at' else p.closes_at end,
    phone = case when n ? 'phone' then n ->> 'phone' else p.phone end,
    pitch = case when n ? 'pitch' then n ->> 'pitch' else p.pitch end,
    story = case when n ? 'story' then n ->> 'story' else p.story end,
    photos = case when n ? 'photos' then coalesce(array(select jsonb_array_elements_text(n -> 'photos')), '{}') else p.photos end,
    website_url = case when n ? 'website_url' then n ->> 'website_url' else p.website_url end,
    instagram_url = case when n ? 'instagram_url' then n ->> 'instagram_url' else p.instagram_url end,
    facebook_url = case when n ? 'facebook_url' then n ->> 'facebook_url' else p.facebook_url end,
    whatsapp_url = case when n ? 'whatsapp_url' then n ->> 'whatsapp_url' else p.whatsapp_url end,
    opentable_url = case when n ? 'opentable_url' then n ->> 'opentable_url' else p.opentable_url end,
    uber_eats_url = case when n ? 'uber_eats_url' then n ->> 'uber_eats_url' else p.uber_eats_url end,
    hours = case when n ? 'hours' then n -> 'hours' else p.hours end,
    description = case when n ? 'description' then n ->> 'description' else p.description end,
    menu_pdf_url = case when n ? 'menu_pdf_url' then n ->> 'menu_pdf_url' else p.menu_pdf_url end,
    menu_pdf_name = case when n ? 'menu_pdf_name' then n ->> 'menu_pdf_name' else p.menu_pdf_name end,
    tags = case when n ? 'tags' then coalesce(array(select jsonb_array_elements_text(n -> 'tags')), '{}') else p.tags end,
    zone = case when n ? 'zone' then n ->> 'zone' else p.zone end,
    city = case when n ? 'city' then n ->> 'city' else p.city end,
    menus = case when n ? 'menus' then n -> 'menus' else p.menus end,
    products = case when n ? 'products' then n -> 'products' else p.products end,
    business_state = case when n ? 'business_state' then n ->> 'business_state' else p.business_state end,
    business_state_at = case when n ? 'business_state_at' then (n ->> 'business_state_at')::timestamptz else p.business_state_at end,
    family_keys = case when n ? 'family_keys' then (select array_agg(x) from jsonb_array_elements_text(nullif(n -> 'family_keys', 'null'::jsonb)) x) else p.family_keys end,
    profile_photo = case when n ? 'profile_photo' then n ->> 'profile_photo' else p.profile_photo end,
    slug = coalesce(case when n ? 'slug' then n ->> 'slug' end, p.slug),
    state = coalesce(case when n ? 'state' then (n ->> 'state')::public.place_state end, p.state),
    content_state = coalesce(case when n ? 'content_state' then (n ->> 'content_state')::public.content_state end, p.content_state),
    currency = coalesce(case when n ? 'currency' then n ->> 'currency' end, p.currency)
  where p.id = p_id;

  update public.place_google g set
    google_place_id = case when n ? 'google_place_id' then n ->> 'google_place_id' else g.google_place_id end,
    google_name = case when n ? 'google_name' then n ->> 'google_name' else g.google_name end,
    google_stars_overall = case when n ? 'google_stars_overall' then (n ->> 'google_stars_overall')::numeric else g.google_stars_overall end,
    google_review_count = case when n ? 'google_review_count' then (n ->> 'google_review_count')::integer else g.google_review_count end,
    google_reviews = case when n ? 'google_reviews' then n -> 'google_reviews' else g.google_reviews end,
    google_types = case when n ? 'google_types' then coalesce(nullif(n -> 'google_types', 'null'::jsonb), '[]'::jsonb) else g.google_types end,
    google_source_types = case when n ? 'google_source_types' then coalesce(nullif(n -> 'google_source_types', 'null'::jsonb), '[]'::jsonb) else g.google_source_types end,
    google_tags = case when n ? 'google_tags' then coalesce(array(select jsonb_array_elements_text(n -> 'google_tags')), '{}') else g.google_tags end,
    google_address = case when n ? 'google_address' then n -> 'google_address' else g.google_address end,
    google_maps_url = case when n ? 'google_maps_url' then n ->> 'google_maps_url' else g.google_maps_url end,
    popular_times = case when n ? 'popular_times' then n -> 'popular_times' else g.popular_times end,
    google_found = case when n ? 'google_found' then coalesce((n ->> 'google_found')::boolean, false) else g.google_found end
  where g.place_id = p_id;

  update public.place_foursquare f set
    foursquare_place_id = case when n ? 'foursquare_place_id' then n ->> 'foursquare_place_id' else f.foursquare_place_id end,
    foursquare_url = case when n ? 'foursquare_url' then n ->> 'foursquare_url' else f.foursquare_url end,
    foursquare_popularity = case when n ? 'foursquare_popularity' then (n ->> 'foursquare_popularity')::double precision else f.foursquare_popularity end,
    foursquare_popularity_at = case when n ? 'foursquare_popularity_at' then (n ->> 'foursquare_popularity_at')::timestamptz else f.foursquare_popularity_at end,
    foursquare_details = case when n ? 'foursquare_details' then n -> 'foursquare_details' else f.foursquare_details end,
    foursquare_details_at = case when n ? 'foursquare_details_at' then (n ->> 'foursquare_details_at')::timestamptz else f.foursquare_details_at end
  where f.place_id = p_id;

  update public.place_enrichment e set
    enrichment = case when n ? 'enrichment' then coalesce(nullif(n -> 'enrichment', 'null'::jsonb), e.enrichment) else e.enrichment end,
    enrichment_sources = case when n ? 'enrichment_sources' then n -> 'enrichment_sources' else e.enrichment_sources end,
    source_sync = case when n ? 'source_sync' then n -> 'source_sync' else e.source_sync end,
    enriched_at = case when n ? 'enriched_at' then (n ->> 'enriched_at')::timestamptz else e.enriched_at end,
    embedding = case when n ? 'embedding' then (n ->> 'embedding')::extensions.vector else e.embedding end,
    embedding_source_text = case when n ? 'embedding_source_text' then n ->> 'embedding_source_text' else e.embedding_source_text end,
    visiting_hours = case when n ? 'visiting_hours' then n -> 'visiting_hours' else e.visiting_hours end,
    instagram_followers_count = case when n ? 'instagram_followers_count' then (n ->> 'instagram_followers_count')::integer else e.instagram_followers_count end,
    facebook_followers = case when n ? 'facebook_followers' then (n ->> 'facebook_followers')::integer else e.facebook_followers end,
    instagram_found = case when n ? 'instagram_found' then coalesce((n ->> 'instagram_found')::boolean, false) else e.instagram_found end,
    facebook_found = case when n ? 'facebook_found' then coalesce((n ->> 'facebook_found')::boolean, false) else e.facebook_found end
  where e.place_id = p_id;

  update public.place_settings s set
    reservations_enabled = case when n ? 'reservations_enabled' then coalesce((n ->> 'reservations_enabled')::boolean, true) else s.reservations_enabled end,
    reservation_channel = case when n ? 'reservation_channel' then n ->> 'reservation_channel' else s.reservation_channel end,
    reservation_target = case when n ? 'reservation_target' then n ->> 'reservation_target' else s.reservation_target end,
    prepay_enabled = case when n ? 'prepay_enabled' then coalesce((n ->> 'prepay_enabled')::boolean, false) else s.prepay_enabled end,
    payments_enabled = case when n ? 'payments_enabled' then coalesce((n ->> 'payments_enabled')::boolean, false) else s.payments_enabled end
  where s.place_id = p_id;
end;
$$;
revoke execute on function public.place_view_write(uuid, jsonb, jsonb) from public, anon, authenticated;

-- Only the columns a statement changed reach the tables: an unchanged column
-- is left out of the diff, so the tables' own triggers see a real write.
create or replace function public.place_view_diff(n jsonb, o jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    from jsonb_each(n) as x(k, v)
   where o is null or (o -> k) is distinct from v
$$;

create or replace function public.profiles_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n jsonb := public.place_view_diff(to_jsonb(new), to_jsonb(old)) - 'family_keys' - 'profile_photo' - 'visiting_weights' - 'id' - 'created_at' - 'updated_at' - 'boost_tier' - 'request_count';
begin
  perform public.place_view_write(old.id, v_n, to_jsonb(old));
  return new;
end;
$$;

create or replace function public.place_profiles_view_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_n jsonb := public.place_view_diff(to_jsonb(new), to_jsonb(old)) - 'visiting_weights' - 'id' - 'created_at' - 'updated_at';
begin
  if (v_n ? 'request_count') then
    update public.places set request_count = new.request_count where id = old.id;
  end if;
  perform public.place_view_write(old.id, v_n - 'request_count', to_jsonb(old));
  return new;
end;
$$;

-- Insert through `profiles` (seed.sql): the place row, then its 1:1 rows.
create or replace function public.profiles_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid := coalesce(new.id, gen_random_uuid());
  v_n jsonb;
begin
  insert into public.places (id, created_at, updated_at, slug, name, state, content_state, currency, category)
  values (
    v_id, coalesce(new.created_at, now()), coalesce(new.updated_at, now()), new.slug,
    coalesce(nullif(btrim(new.name), ''), nullif(btrim(new.google_name), '')),
    coalesce(new.state, 'active'::public.place_state),
    coalesce(new.content_state, 'generating'::public.content_state),
    coalesce(new.currency, 'MXN'), new.category
  );
  v_n := jsonb_strip_nulls(to_jsonb(new)) - 'id' - 'created_at' - 'updated_at' - 'slug' - 'state' - 'content_state'
       - 'currency' - 'category' - 'family_keys' - 'profile_photo' - 'visiting_weights' - 'boost_tier' - 'request_count';
  perform public.place_view_write(v_id, v_n, null);
  new.id := v_id;
  return new;
end;
$$;

-- Insert through `place_profiles` needs a slug the old shape never had: the
-- old Create inserted place_profiles first, then places. Those minutes refuse
-- it (the caller reports a failed create, nothing is half-written).
create or replace function public.place_profiles_view_insert()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  raise exception 'place_profiles is a view since MESITA-5494: insert into places'
    using errcode = '0A000';
end;
$$;

create or replace function public.place_profiles_view_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.places where id = old.id;
  return old;
end;
$$;

create trigger profiles_insert_trg instead of insert on public.profiles
  for each row execute function public.profiles_insert();
create trigger profiles_update_trg instead of update on public.profiles
  for each row execute function public.profiles_update();
create trigger place_profiles_insert_trg instead of insert on public.place_profiles
  for each row execute function public.place_profiles_view_insert();
create trigger place_profiles_update_trg instead of update on public.place_profiles
  for each row execute function public.place_profiles_view_update();
create trigger place_profiles_delete_trg instead of delete on public.place_profiles
  for each row execute function public.place_profiles_view_delete();

-- ━━━ 7. Who may read what (visibility stays in RLS, MESITA-1276) ━━━━━━━━━━━━━━

-- places: today's policy; the moved columns join the column grant.
grant select (
  name, lat, lng, address, timezone, zone, city, category, category_label, price_level, family_keys, tags,
  phone, hours, closes_at, pitch, story, description, photos, profile_photo, menus, menu_pdf_url,
  menu_pdf_name, products, website_url, instagram_url, facebook_url, whatsapp_url, opentable_url,
  uber_eats_url, business_state, business_state_at, request_count
) on public.places to anon, authenticated;

-- The 1:1 tables: a row is visible when its place is (today's place_profiles policy).
alter table public.place_google enable row level security;
alter table public.place_foursquare enable row level security;
alter table public.place_enrichment enable row level security;

revoke all on table public.place_google, public.place_foursquare, public.place_enrichment from public, anon, authenticated;
grant all on table public.place_google, public.place_foursquare, public.place_enrichment to service_role;
-- place_enrichment is read by the two public views (embedding, enriched_at,
-- followers, visiting hours), so it carries the same grant as the others.
grant select on table public.place_google, public.place_foursquare, public.place_enrichment to anon, authenticated;

create policy place_google_select_public_visible on public.place_google
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_google.place_id));
create policy place_foursquare_select_public_visible on public.place_foursquare
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_foursquare.place_id));
create policy place_enrichment_select_public_visible on public.place_enrichment
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_enrichment.place_id));

-- place_settings: the payment switches stay EF-only; the five flags the
-- public views show are column-granted.
grant select (place_id, reservations_enabled, reservation_channel, reservation_target, prepay_enabled, payments_enabled)
  on public.place_settings to anon, authenticated;
create policy place_settings_select_public_visible on public.place_settings
  for select to anon, authenticated
  using (exists (select 1 from public.places u where u.id = place_settings.place_id));

revoke all on table public.profiles, public.place_profiles, public.place_payment_settings from public, anon, authenticated;
grant select on table public.profiles, public.place_profiles to anon, authenticated;
grant all on table public.profiles, public.place_profiles, public.place_payment_settings to service_role;

-- ━━━ 8. Proof: every place reads the same through the new shape ━━━━━━━━━━━━━━━

do $verify$
declare
  v_old bigint;
  v_bad bigint;
begin
  select count(*) into v_old from public.place_profiles_5450_backup;
  if v_old <> (select count(*) from public.places)
     or v_old <> (select count(*) from public.place_google)
     or v_old <> (select count(*) from public.place_foursquare)
     or v_old <> (select count(*) from public.place_enrichment)
     or v_old <> (select count(*) from public.place_settings)
     or v_old <> (select count(*) from public.profiles)
     or v_old <> (select count(*) from public.place_profiles) then
    raise exception 'MESITA-5494: row counts differ after the copy';
  end if;

  select count(*) into v_bad
    from places_5450_old_profiles o
    full join public.profiles n on n.id = o.id
   where n.id is null or o.id is null
      or (to_jsonb(o) - 'updated_at') is distinct from (to_jsonb(n) - 'updated_at');
  if v_bad > 0 then
    raise exception 'MESITA-5494: % place(s) read differently through profiles', v_bad;
  end if;

  select count(*) into v_bad
    from places_5450_old_place_profiles o
    full join public.place_profiles n on n.id = o.id
   where n.id is null or o.id is null
      or (to_jsonb(o) - 'updated_at') is distinct from (to_jsonb(n) - 'updated_at');
  if v_bad > 0 then
    raise exception 'MESITA-5494: % place(s) read differently through place_profiles', v_bad;
  end if;

  select count(*) into v_bad
    from places_5450_old_place_profiles o
    join public.places n on n.id = o.id
   where n.content_state <> 'generating' and n.updated_at is distinct from o.updated_at;
  if v_bad > 0 then
    raise exception 'MESITA-5494: % place(s) lost their profile stamp', v_bad;
  end if;

  select count(*) into v_bad
    from places_5450_old_settings o
    full join public.place_payment_settings n on n.place_id = o.place_id
   where o.place_id is not null and to_jsonb(o) is distinct from to_jsonb(n);
  if v_bad > 0 then
    raise exception 'MESITA-5494: % payment setting row(s) changed', v_bad;
  end if;
end
$verify$;
