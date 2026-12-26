-- Schema invariants — asserted against a database built from EVERY migration.
--
-- Migrations already carry DO-block assertions (the 5A posture Pato picked in
-- /plan-eng-review 2026-08-09). Those verify the world at the moment the
-- migration runs and are blind to the failure that actually happened: a LATER
-- migration silently undoing them. 20260712040000 dropped security_invoker off
-- the projects_view rebuild and nobody noticed until an audit, because the
-- migration that asserted the invariant had already passed months earlier.
--
-- This file runs AFTER the last migration, so it sees the final schema — the
-- one that gets deployed. It is the only place in the repo where that is true.
--
-- Rules of the house:
--   * assert the LIVE name. `projects_view` became `public.profiles` in
--     20260818092000_rename_entities; a test pinned to a dead name passes
--     vacuously forever.
--   * derive sets in code where a set is the claim (the survivor registry
--     below reads pg_class rather than trusting a hand-listed table name).
--   * every assertion names the consequence, not the mechanism — the message
--     is what a future agent reads at 3am off a red check.

begin;

create extension if not exists pgtap with schema public;

select plan(193);

-- ━━━ A place is five tables; the old views are gone (MESITA-5450) ━━━━━━━━━━━━

select hasnt_view('public', 'profiles', 'the profiles view is gone (readers use _shared/places/place-read.ts)');
select hasnt_view('public', 'place_profiles', 'the place_profiles view is gone');
select hasnt_view('public', 'place_payment_settings', 'the place_payment_settings view is gone (place_settings)');
select hasnt_table('public', 'place_profiles_5450_backup', 'the pre-split backup is gone (MESITA-5450 4d)');

-- MESITA-1704: a privilege bit is not a read. Run the read every guest
-- browse runs, as each client role: the place and its public 1:1 columns.
-- The three research tables are not public (MESITA-6197): the clients read
-- places and place_settings only; Edge Functions read the rest.
create or replace function pg_temp.client_role_reads_places(role_name text)
returns text language plpgsql as $probe$
declare verdict text;
begin
  begin
    execute format('set local role %I', role_name);
    perform p.id, p.slug, p.status, p.content_status, p.currency, p.name, p.photos, p.lat, p.lng,
            s.reservations_enabled, s.prepay_enabled
       from public.places p
       join public.place_settings s on s.place_id = p.id
      limit 1;
    reset role;
    verdict := 'OK';
  exception when others then
    reset role;
    verdict := sqlstate || ' ' || sqlerrm;
  end;
  return verdict;
end $probe$;

select is(
  pg_temp.client_role_reads_places('anon'), 'OK',
  'anon can actually READ a place and its public 1:1 columns'
);

select is(
  pg_temp.client_role_reads_places('authenticated'), 'OK',
  'authenticated can actually READ a place and its public 1:1 columns'
);

select throws_ok(
  $$set local role anon; select google_name from public.place_google limit 1$$,
  '42501', null,
  'anon cannot read place_google: EF-only (MESITA-6248)'
);
reset role;

select throws_ok(
  $$set local role authenticated; select enriched_at from public.place_enrichment limit 1$$,
  '42501', null,
  'authenticated cannot read place_enrichment: EF-only (MESITA-6248)'
);
reset role;

select ok(
  exists (select 1 from pg_trigger where tgrelid = 'public.places'::regclass and tgname = 'places_children_init' and not tgisinternal),
  'places_children_init is bound (every place gets its four 1:1 rows)'
);

-- ━━━ places.name — Google's name, copied by trigger (MESITA-6669; on places since MESITA-5494) ━━━

select ok(
  exists (
    select 1 from pg_trigger
     where tgrelid = 'public.places'::regclass
       and not tgisinternal
       and tgname = 'places_name_fallback_trg'
  ),
  'places_name_fallback_trg is bound (the name follows google_name)'
);

select ok(
  exists (
    select 1 from pg_trigger
     where tgrelid = 'public.place_google'::regclass
       and not tgisinternal
       and tgname = 'place_google_name_to_place_trg'
  ),
  'place_google_name_to_place_trg is bound (a new Google name reaches places.name, MESITA-6669)'
);

select col_not_null(
  'public', 'places', 'name',
  'places.name is NOT NULL (every place resolves a label)'
);

select ok(
  exists (
    select 1 from pg_constraint
     where conrelid = 'public.places'::regclass
       and conname = 'places_name_present'
  ),
  'places_name_present survives (a place always has a name, MESITA-2828)'
);

-- Behaviour, not just catalog shape: the resolution order is the product law.
savepoint before_name_probe;

-- MESITA-6669: `name` is Google's name. A trigger copies place_google.google_name
-- into it; a written name loses to Google's; a blank Google name keeps the last one.
insert into public.places (id, slug, name)
values ('00000000-0000-4000-8000-0000000f0f0f', 'mesita-6669-probe', '  Tacos Martin  ');

select is(
  (select name from public.places where id = '00000000-0000-4000-8000-0000000f0f0f'),
  'Tacos Martin'::text,
  'Create''s seed is stored trimmed until Google names the place'
);

update public.place_google set google_name = 'Tacos Martín Centro'
 where place_id = '00000000-0000-4000-8000-0000000f0f0f';

select is(
  (select name from public.places where id = '00000000-0000-4000-8000-0000000f0f0f'),
  'Tacos Martín Centro'::text,
  'a Google name reaches places.name'
);

update public.places set name = 'Los Tacos Martin'
 where id = '00000000-0000-4000-8000-0000000f0f0f';

select is(
  (select name from public.places where id = '00000000-0000-4000-8000-0000000f0f0f'),
  'Tacos Martín Centro'::text,
  'a written name never beats Google''s'
);

update public.place_google set google_name = '   '
 where place_id = '00000000-0000-4000-8000-0000000f0f0f';

select is(
  (select name from public.places where id = '00000000-0000-4000-8000-0000000f0f0f'),
  'Tacos Martín Centro'::text,
  'a blank Google name keeps the last name'
);

select is(
  (select is_generated from information_schema.columns
    where table_schema = 'public' and table_name = 'places' and column_name = 'name'),
  'NEVER'::information_schema.character_data,
  'places.name is stored, not generated'
);

-- No name at all: a new place with neither a name nor a Google name is refused.
-- The NOT NULL and the check both fire; Postgres does not promise which.
select throws_ok(
  $$insert into public.places (id, slug, name)
    values ('00000000-0000-4000-8000-0000000f0f1f', 'mesita-6669-blank', '  ')$$,
  null::char(5), null::text,
  'a place with neither a name nor a Google name is rejected'
);

rollback to savepoint before_name_probe;

-- ━━━ Reservations: one switch, one number (MESITA-3622) ━━━━━━━━━━━━━━━━━━━━━
--
-- `reservations_enabled` is Business › Reservations' On/Off and nothing else
-- writes it after Create's seed. MESITA-1737's trigger forced it from
-- `reservation_channel`; reservations are received by phone now, so the
-- channel decides nothing and must not flip the switch. Behaviour, not
-- catalog shape. The switch lives on place_settings since MESITA-5494.

savepoint before_reservations_probe;

insert into public.places (id, slug, name)
values ('00000000-0000-4000-8000-0000000f0f10', 'mesita-3622-probe', 'Cena Tardía');

select is(
  (select reservations_enabled from public.place_settings
    where place_id = '00000000-0000-4000-8000-0000000f0f10'),
  true,
  'the seed stands on a place nobody has answered for'
);

update public.place_settings set reservation_channel = 'none'
 where place_id = '00000000-0000-4000-8000-0000000f0f10';

select is(
  (select reservations_enabled from public.place_settings
    where place_id = '00000000-0000-4000-8000-0000000f0f10'),
  true,
  'a channel pick no longer flips the Reservations switch (MESITA-3622)'
);

update public.place_settings set reservations_enabled = false, reservation_channel = 'phone'
 where place_id = '00000000-0000-4000-8000-0000000f0f10';

select is(
  (select reservations_enabled from public.place_settings
    where place_id = '00000000-0000-4000-8000-0000000f0f10'),
  false,
  'the switch Off stays Off whatever the channel says (MESITA-3622)'
);

-- Party size is 1–10 in the database too (Pato, MESITA-3613/3622). The
-- CHECK must exist and be validated: a NOT VALID one would let old rows lie.
select ok(
  exists (
    select 1 from pg_constraint
     where conrelid = 'public.reservations'::regclass
       and conname = 'reservations_party_size_check'
       and convalidated
       and pg_get_constraintdef(oid) ilike '%party_size >= 1%party_size <= 10%'
  ),
  'reservations refuses a party outside 1–10 (MESITA-3622)'
);

-- MESITA-5451: the four call legs and the change left the reservation row.
select is(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and table_name = 'reservations'
      and (column_name in ('state', 'attempts', 'attempts_state', 'last_call_state', 'callback_state',
                           'notice_state', 'notice_kind', 'reminder_state', 'reminder_at',
                           'consumer_notify', 'confirm_notify')
           or column_name like 'change\_%' or column_name like '%conversation_id'
           or column_name like '%next_attempt_at' or column_name like '%\_attempts')),
  0::bigint,
  'reservations holds no call or change column (they are reservation_calls / reservation_changes)'
);

-- The CHECK keeps the channel column two-state: NULL or a real pick.
select throws_ok(
  $$update public.place_settings set reservation_channel = ''
     where place_id = '00000000-0000-4000-8000-0000000f0f10'$$,
  '23514'::char(5), null::text,
  'an empty reservation_channel is refused by the schema (so "unanswered" can only be NULL)'
);

-- MESITA-1799: a newly discovered place nobody has answered for offers Reserve.
insert into public.places (id, slug, name)
values ('00000000-0000-4000-8000-0000000f0f11', 'mesita-1799-probe', 'Default On');

select is(
  (select reservations_enabled from public.place_settings
    where place_id = '00000000-0000-4000-8000-0000000f0f11'),
  true,
  'a newly discovered place offers Reserve by default (MESITA-1799)'
);

rollback to savepoint before_reservations_probe;

-- ━━━ A place is five tables (MESITA-5494) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- place_settings shows a row when its place is visible (MESITA-1276); the
-- Google, Foursquare and enrichment tables are EF-only (MESITA-6248).

select is_empty(
  $$select t from unnest(array['place_google', 'place_foursquare', 'place_enrichment', 'place_settings']) t
     where not (select relrowsecurity from pg_class where oid = ('public.' || t)::regclass)$$,
  'the four 1:1 place tables run RLS'
);

select is_empty(
  $$select t from unnest(array['place_google', 'place_foursquare', 'place_enrichment']) t
     where exists (select 1 from pg_policy where polrelid = ('public.' || t)::regclass)
        or has_table_privilege('anon', 'public.' || t, 'SELECT')
        or has_table_privilege('authenticated', 'public.' || t, 'SELECT')$$,
  'the Google, Foursquare and enrichment tables are EF-only: no policy, no client grant (MESITA-6248)'
);

select ok(
  exists (select 1 from pg_policy where polrelid = 'public.place_settings'::regclass
           and polname = 'place_settings_select_public_visible'),
  'place_settings keeps its place-visible read policy for the five public flags'
);

select is_empty(
  $$select c from unnest(array['pay_cards', 'loyalty_cards', 'cash_payments', 'prepayments', 'stripe_payments',
                               'voucher_200', 'voucher_1000', 'voucher_5000']) c
     where has_column_privilege('anon', 'public.place_settings', c, 'SELECT')
        or has_column_privilege('authenticated', 'public.place_settings', c, 'SELECT')$$,
  'the payment switches on place_settings stay EF-only'
);

select is_empty(
  $$select p.id from public.places p
     where not exists (select 1 from public.place_google g where g.place_id = p.id)
        or not exists (select 1 from public.place_foursquare f where f.place_id = p.id)
        or not exists (select 1 from public.place_enrichment e where e.place_id = p.id)
        or not exists (select 1 from public.place_settings s where s.place_id = p.id)$$,
  'every place has its four 1:1 rows (places_children_init)'
);

-- MESITA-5450 4d: the place's three statuses are named status, content_status
-- and business_status; the old names are JSON fields only (the place door maps them).
select hasnt_column('public', 'places', 'state', 'places.state is now places.status');
select hasnt_column('public', 'places', 'content_state', 'places.content_state is now places.content_status');
select hasnt_column('public', 'places', 'business_state', 'places.business_state is now places.business_status');

-- ━━━ Wave 0 — place secrets stay off the publishable key ━━━━━━━━━━━━━━━━━━━

select ok(
  not has_table_privilege('anon', 'public.places', 'SELECT'),
  'anon has no table-level SELECT on public.places (table SELECT implies every column, including PIN)'
);

select ok(
  not has_table_privilege('authenticated', 'public.places', 'SELECT'),
  'authenticated has no table-level SELECT on public.places'
);

select ok(
  has_table_privilege('service_role', 'public.places', 'SELECT'),
  'service_role keeps table SELECT on public.places (every place EF reads it)'
);

select is_empty(
  $$select c.column_name
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.table_name = 'places'
       and c.column_name in (
         -- MESITA-1892 moved the merchant's legal identity onto `places`
         -- from a table no client role could reach at all. `places` is
         -- column-granted, so the same secrecy now has to be stated as the
         -- ABSENCE of a grant — which is exactly what this slot checks.
         -- MESITA-2091 dropped every one of these columns; the slot stays so
         -- one that comes back cannot come back client-readable.
         'check_pin', 'staff_pin', 'cfdi_rfc', 'cfdi_cp', 'cfdi_razon_social',
         'rfc', 'legal_name', 'stripe_billing_customer_id'
       )
       and (
         has_column_privilege('anon', 'public.places', c.column_name, 'SELECT')
         or has_column_privilege(
           'authenticated', 'public.places', c.column_name, 'SELECT'
         )
       )$$,
  'anon and authenticated have no SELECT on existing PIN / CFDI / legal-identity columns'
);

-- Re-pointed from places.plan, which MESITA-2091 dropped. `status` is the
-- column RLS filters on AND the view projects, so losing its grant breaks
-- the guest browse twice over.
select ok(
  has_column_privilege('anon', 'public.places', 'status', 'SELECT'),
  'anon keeps SELECT on places.state (RLS filters on it)'
);

-- Every place column a guest screen reads is client-readable: the ones the
-- profiles view used to project, now read straight off places (MESITA-5450).
select is_empty(
  $$select c from unnest(array['id', 'slug', 'name', 'status', 'content_status', 'currency',
                               'lat', 'lng', 'address', 'timezone', 'zone', 'city', 'category', 'category_label',
                               'price_level', 'family_keys', 'tags', 'phone', 'hours', 'closes_at', 'pitch',
                               'story', 'description', 'photos', 'profile_photo', 'menus', 'menu_pdf_url',
                               'menu_pdf_name', 'products', 'website_url', 'instagram_url', 'facebook_url',
                               'whatsapp_url', 'opentable_url', 'uber_eats_url', 'business_status',
                               'business_state_at', 'created_at', 'updated_at']) c
     where not has_column_privilege('anon', 'public.places', c, 'SELECT')
        or not has_column_privilege('authenticated', 'public.places', c, 'SELECT')$$,
  'every public places column is client-readable (anon and authenticated)'
);

-- MESITA-6243: the guest place read (consumer-place-get, anon client) names
-- both columns; revoking them (MESITA-6197) made every place read 500.
select is_empty(
  $$select c from unnest(array['request_count', 'premier_tier']) c
     where not has_column_privilege('anon', 'public.places', c, 'SELECT')
        or not has_column_privilege('authenticated', 'public.places', c, 'SELECT')$$,
  'the demand counter and the Premier tier are client-readable: the guest place read names them (MESITA-6243)'
);

select ok(
  not has_table_privilege('anon', 'public.consumers', 'SELECT'),
  'anon has no leftover SELECT on public.consumers'
);

select ok(
  not has_table_privilege('authenticated', 'public.consumers', 'SELECT')
    and not has_any_column_privilege('authenticated', 'public.consumers', 'SELECT'),
  'authenticated has no SELECT on public.consumers: clients reach a guest only through Edge Functions (MESITA-6195)'
);

select is_empty(
  $$select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'profiles_delete'$$,
  'profiles_delete is gone (no DELETE trigger; it hard-deleted both rows)'
);

-- ━━━ Identity — a guest is a person, not a class or a plan ━━━━━━━━━━━━━━━━━━
--
-- MESITA-2091 dropped classes, consumer plans and their subscriptions. What a
-- consumer row keeps: who they are, their member number, their Instagram,
-- and the tombstone. MESITA-2553's `plan` (free or premium) stays; its
-- `guest_class` (regular or vip) left with VIP (MESITA-5458).

select is_empty(
  $$select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'consumers'
       and (column_name like 'class\_%' or column_name like 'invitation\_%'
            or column_name like 'privacy\_%'
            or column_name = 'stripe_customer_id')$$,
  'consumers keeps no class, invitation, privacy or Stripe column (First Stage has none of them)'
);

select has_column(
  'public', 'consumers', 'deleted_at',
  'consumers.deleted_at exists (deletion is a state; tickets stay)'
);

select ok(
  not exists (select 1 from pg_policy where polrelid = 'public.consumers'::regclass)
    and (select relrowsecurity from pg_class where oid = 'public.consumers'::regclass),
  'consumers keeps RLS on and no policy: the EF-only lockdown (MESITA-6195 dropped consumers_select_self)'
);

-- MESITA-1305 taught that a Reset body which still writes a retired table or
-- column aborts the button at the worst moment, and the classes / plan
-- reseeds it used to carry are exactly that now. Probe the live function
-- text, not a fixture: a CREATE OR REPLACE that copied an older body back
-- would resurrect them.
select ok(
  pg_get_functiondef('public.admin_reset_database()'::regprocedure)
    !~ '\y(classes|consumer_plans|place_plans|membership_plans)\y',
  'admin_reset_database reseeds no dropped vocabulary (classes, consumer_plans, place_plans, membership_plans)'
);

-- ━━━ Attics — twins, dead tables, dead URLs ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is_empty(
  $$select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'places'
       and column_name in ('staff_pin', 'requires_story')$$,
  'places.staff_pin and requires_story are gone'
);

select is_empty(
  $$select c.relname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and a.attname = 'ticket_code'
       and a.attnum > 0 and not a.attisdropped
       and c.relkind in ('r', 'p', 'v', 'm', 'f')$$,
  'no public relation still has a ticket_code column — schema-wide, matching its project_id twin from the same cutover'
);

select is_empty(
  $$select 1 from information_schema.columns
     where table_schema = 'public' and table_name in ('places', 'place_google', 'place_foursquare', 'place_enrichment', 'place_settings')
       and column_name in ('tiktok_url', 'tripadvisor_url', 'yelp_url', 'resy_url', 'didi_food_url', 'x_url', 'threads_url', 'reddit_url')$$,
  'dead place URL columns are gone (MESITA-4569 added five)'
);

-- Inverted by MESITA-2091. The four NULL/false dummies existed only so EFs
-- deployed before their columns dropped could still SELECT them; nothing
-- reads them now, and a dummy that comes back is a column nobody can write.
select ok(
  (
    select count(*) from information_schema.columns
     where table_schema = 'public' and table_name in ('places', 'place_google', 'place_foursquare', 'place_enrichment', 'place_settings')
       and column_name in ('tiktok_url', 'tripadvisor_url', 'yelp_url', 'requires_story', 'resy_url', 'didi_food_url', 'x_url', 'threads_url', 'reddit_url')
  ) = 0,
  'no place table carries the dummy leftover or dropped link columns'
);

select ok(
  to_regclass('public.guest_make_goods') is null,
  'guest_make_goods is gone'
);

select ok(
  to_regclass('public.refund_requests') is null,
  'refund_requests is gone'
);

-- MESITA-1722 inverted this assertion in place, so the plan count is unchanged.
-- It used to assert places.cfdi_rfc EXISTS: the column was created cloud-side
-- by the pre-monorepo standalone repo, and 20260825001000 back-filled it into
-- the ledger so local replay would stop 42703-ing the Wave 0 pins. Its only
-- writer was the ghost EF business-web-update-cfdi, which had no repo source
-- and had already stopped working when MESITA-1590 renamed `projects`. All
-- three CFDI columns are dropped now, so the same slot guards the drop instead
-- of the back-fill.
select is_empty(
  $$select c.column_name
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.table_name = 'places'
       and c.column_name in ('cfdi_rfc', 'cfdi_razon_social', 'cfdi_cp')$$,
  'the three CFDI columns are gone from places'
);

-- ━━━ Honest keys — no project_id column left ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is_empty(
  $$select c.relname
      from pg_attribute a
      join pg_class c on c.oid = a.attrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and a.attname = 'project_id'
       and a.attnum > 0 and not a.attisdropped
       and c.relkind in ('r', 'p', 'v', 'm', 'f')$$,
  'no public relation still has a project_id column (views and matviews included: the 20260825 rename only touched base tables, so a view is where it would come back)'
);

-- MESITA-1720. The catalogue pins above (project_id here, ticket_code in
-- Attics) cannot see a function body. ALTER RENAME does not rewrite
-- PL/pgSQL or LANGUAGE sql, which is how 20260906000000 shipped
-- jsonb_build_object('project_id', v_row.place_id) inside
-- run_place_enrichment_stages (retired, MESITA-2424) — live until a later migration fixed it by
-- hand. Scan prosrc (the body), never pg_get_functiondef: the definer text
-- includes the signature, and two functions deliberately keep the argument
-- name p_project_id (42P13 refuses to rename it without DROP, which would
-- cascade onto storage RLS). \y is a word boundary and _ is a word char, so
-- p_project_id does not match; a body that still names the retired COLUMN
-- is never excused.
select is_empty(
  $$select n.nspname || '.' || p.proname
         || '(' || pg_get_function_identity_arguments(p.oid) || ')' as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosrc ~* '\y(project_id|ticket_code)\y'$$,
  'no public function body names retired columns project_id or ticket_code (ALTER RENAME does not rewrite plpgsql; this is how the enrichment dispatcher shipped a dead wire key)'
);

-- Inverted by MESITA-2091. This pinned is_place_member (renamed from
-- is_project_member by MESITA-1590) because nine storage policies called it.
-- Place members are gone, those policies now ask is_super_admin() alone, and
-- a surviving is_place_member would be a door that reads a dropped table.
select ok(
  not exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = 'is_place_member'
  ),
  'is_place_member is gone (no place members; place-bucket writes are super-admin only)'
);

-- ━━━ Ghost names + HNSW ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

select is_empty(
  $$select tgname from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
     where c.relname = 'places' and not tgisinternal
       and tgname = 'units_set_updated_at'$$,
  'units_set_updated_at is gone from places'
);

select ok(
  exists (
    select 1 from pg_trigger t
      join pg_class c on c.oid = t.tgrelid
     where c.relname = 'places' and not tgisinternal
       and tgname = 'places_set_updated_at'
  ),
  'places_set_updated_at is bound'
);

select ok(
  exists (
    select 1 from pg_class
     where relname = 'place_enrichment_embedding_hnsw' and relkind = 'i'
  ),
  'place_enrichment_embedding_hnsw exists'
);

-- MESITA-1248: leftover atlas_* / memo_* scalars folded into jsonb.
select is(
  (select count(*)::bigint from information_schema.columns
    where table_schema = 'public' and table_name = 'app_config'
      and column_name ~ '^(atlas_|memo_)'
      and column_name <> 'memo_config'),
  0::bigint,
  'app_config has no leftover atlas_* / memo_* scalars (folded into enrichment_config / memo_config)'
);

select has_column(
  'public', 'app_config', 'enrichment_config',
  'app_config.enrichment_config holds the Crenup knobs'
);

select has_column(
  'public', 'app_config', 'memo_config',
  'app_config.memo_config holds Memo greeting/instructions'
);

-- ━━━ app_config — the Second Stage blobs are gone ━━━━━━━━━━━━━━━━━━━━━━━━━━
--
-- MESITA-2091. controls_config (Credits terms), promos_config (the rewards
-- grid), ojo_config, orders_config, visits_config and verification_config
-- each configured something First Stage does not have.

select is_empty(
  $$select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'app_config'
       and column_name in ('controls_config', 'promos_config', 'ojo_config',
                           'orders_config', 'visits_config', 'verification_config')$$,
  'app_config holds no Second Stage blob (Credits, rewards grid, Ojo, orders, visits, verification)'
);

select has_column(
  'public', 'places', 'request_count',
  'places.request_count is the numeric Requests progress'
);

select has_table(
  'public', 'place_requests',
  'place_requests stores one request per consumer per place'
);

select ok(
  (select relrowsecurity from pg_class
    where oid = 'public.place_requests'::regclass),
  'place_requests has RLS enabled (EF-only; no client policies)'
);

select ok(
  not has_table_privilege('anon', 'public.place_requests', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_requests', 'SELECT'),
  'client roles have no SELECT on place_requests'
);

-- Social v1 (MESITA-2442): EF-only, and its readers are service_role only.
select ok(
  (select relrowsecurity from pg_class
    where oid = 'public.place_activity'::regclass)
    and not has_table_privilege('anon', 'public.place_activity', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_activity', 'SELECT'),
  'place_activity is EF-only (RLS on, no client SELECT)'
);

select ok(
  not has_function_privilege('authenticated', 'public.place_activity_feed(integer, timestamptz, uuid, uuid, uuid, text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_activity_history_by(uuid, text, timestamptz, integer)', 'EXECUTE'),
  'client roles cannot run the Social readers (they name other members)'
);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.social_blocks'::regclass)
    and not has_table_privilege('anon', 'public.social_blocks', 'SELECT')
    and not has_table_privilege('authenticated', 'public.social_blocks', 'INSERT'),
  'social_blocks is EF-only'
);

-- MESITA-2553: Plan defaults to free.
select ok(
  (select column_default from information_schema.columns
    where table_schema = 'public' and table_name = 'consumers'
      and column_name = 'plan') like '''free''%',
  'consumers.plan defaults to free (MESITA-2553)'
);

-- MESITA-4659: "Show my handle on Mesita" is nullable with no default (null =
-- no choice = hidden), and the one rule that reads it is service_role only.
select ok(
  (select is_nullable = 'YES' and column_default is null and data_type = 'boolean'
     from information_schema.columns
    where table_schema = 'public' and table_name = 'consumer_instagram'
      and column_name = 'instagram_handle_shown')
    and not has_function_privilege('anon', 'public.place_shown_handle(public.consumers)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.place_shown_handle(public.consumers)', 'EXECUTE')
    and has_function_privilege('service_role', 'public.place_shown_handle(public.consumers)', 'EXECUTE'),
  'consumer_instagram.instagram_handle_shown is a nullable boolean with no default; place_shown_handle is service_role only (MESITA-4659)'
);

select ok(
  pg_get_constraintdef((select oid from pg_constraint
    where conname = 'consumers_plan_check' and conrelid = 'public.consumers'::regclass)) like '%premium%'
    and pg_get_constraintdef((select oid from pg_constraint
    where conname = 'consumers_plan_check' and conrelid = 'public.consumers'::regclass)) not like '%''pro''%',
  'consumers.plan is free or premium, never pro (MESITA-2560)'
);

-- MESITA-5458: VIP is deleted. No guest column, table or function is left.
select is_empty(
  $$select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'consumers'
       and (column_name like 'guest\_class%' or column_name like 'vip\_%'
            or column_name like 'instagram\_vip\_%')$$,
  'consumers has no guest_class or VIP column (MESITA-5458)'
);

select is_empty(
  $$select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'consumers'
       and column_name = 'diamond'$$,
  'consumers has no diamond column (MESITA-2553 replaced it with guest_class)'
);

select ok(
  to_regclass('public.vip_partners') is null
    and to_regclass('public.vip_invitation_codes') is null
    and to_regclass('public.vip_invitation_attempts') is null,
  'the VIP partner, code and attempt tables are gone (MESITA-5458)'
);

select is_empty(
  $$select p.oid::regprocedure from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('admin_remove_vip', 'consumer_redeem_vip_invitation', 'consumer_is_vip_for_money')$$,
  'the VIP functions are gone (MESITA-5458)'
);

select ok(
  pg_get_constraintdef((select oid from pg_constraint
    where conname = 'consumers_reservation_cap_override_check'
      and conrelid = 'public.consumers'::regclass)) like '%1000%',
  'a guest''s reservation cap override is null or 0..1000 (MESITA-2555)'
);

select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public'
      and column_name in ('vip_check', 'voucher_vip', 'returning_vip_bps', 'welcome_vip_bps')),
  0,
  'no VIP money column is left: claims, payment settings, cashback rates (MESITA-5458)'
);

-- MESITA-5452: one bill row from open to paid or ended. Its copies, their
-- links and the pay_guest_codes name are gone; a guest has one live accepted
-- bill; an accepted or paid bill names how it was paid.
select ok(
  to_regclass('public.guest_pay_attempts') is null and to_regclass('public.pay_tabs') is null
    and to_regclass('public.pay_guest_codes') is null and to_regclass('public.pay_codes') is not null
    and not exists (select 1 from information_schema.columns where table_schema = 'public'
                     and ((table_name = 'pay_bills' and column_name = 'attempt_id')
                       or (table_name in ('wallet_payments', 'wallet_entries') and column_name = 'tab_id')))
    and not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
                     and (proname ~ '^pay_(guest|tab)_' or proname in ('guest_pay_phase', 'pay_tabs_close_guest', 'pay_scan_place', 'wallet_card_held')))
    and (select indexdef from pg_indexes where schemaname = 'public' and indexname = 'pay_bills_one_accepted')
          = 'CREATE UNIQUE INDEX pay_bills_one_accepted ON public.pay_bills USING btree (consumer_id, livemode) WHERE (status = ''accepted''::text)'
    and exists (select 1 from pg_constraint where conname = 'pay_bills_paid_has_tender' and conrelid = 'public.pay_bills'::regclass),
  'one bill row: no attempt, tab or guest-code copies; one live accepted bill per guest; a paid bill names its tender (MESITA-5452)'
);

select ok(
  not exists (select 1 from pg_constraint
               where conname = 'consumers_vip_fields_check'
                 and conrelid = 'public.consumers'::regclass),
  'a guest who falls below the VIP bar may keep a recorded partner or end date (MESITA-3850 dropped MESITA-2556''s check)'
);

-- MESITA-4648: what nothing reads is gone.
select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'public'
      and column_name in ('appear_anonymous', 'instagram_is_private', 'vip_until', 'story_reward_cents')),
  0,
  'the dead guest and story columns are gone (MESITA-4648)'
);

-- MESITA-2461: a handle is proved, not typed.
select ok(
  (select relrowsecurity from pg_class
    where oid = 'public.consumer_instagram_claims'::regclass)
    and not has_table_privilege('anon', 'public.consumer_instagram_claims', 'SELECT')
    and not has_table_privilege('authenticated', 'public.consumer_instagram_claims', 'SELECT'),
  'consumer_instagram_claims is EF-only (RLS on, no client SELECT)'
);

-- MESITA-4858: a code is tied to one handle, and the webhook finds the claim
-- by its code, so a code is unique.
select ok(
  (select is_nullable = 'NO' from information_schema.columns
    where table_schema = 'public' and table_name = 'consumer_instagram_claims'
      and column_name = 'handle')
    and exists (select 1 from pg_indexes
      where schemaname = 'public' and tablename = 'consumer_instagram_claims'
        and indexdef ilike 'create unique index%(code)%'),
  'consumer_instagram_claims: handle is required and code is unique (MESITA-4858)'
);

select ok(
  not has_function_privilege('authenticated', 'public.consumer_instagram_prove(text, text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.consumer_instagram_prove(text, text)', 'EXECUTE'),
  'client roles cannot stamp a handle verified'
);

select ok(
  pg_get_functiondef('public.place_activity_visible(public.consumers)'::regprocedure)
    like '%instagram_verified_at is not null%',
  'Social shows only verified Instagram handles'
);

select col_default_is(
  'public', 'consumer_instagram', 'use_instagram_photo', 'false',
  'the Instagram photo is a permission: off by default (MESITA-5233)'
);

select hasnt_column(
  'public', 'consumers', 'show_activity',
  'no Public profile switch: a verified Instagram always shows in Social (MESITA-2552)'
);

-- MESITA-5453: the guest's Instagram is consumer_instagram only.
select is_empty(
  $$select column_name from information_schema.columns
     where table_schema = 'public' and table_name = 'consumers'
       and (column_name like 'instagram\_%' or column_name = 'use_instagram_photo')$$,
  'consumers holds no Instagram column: it lives in consumer_instagram (MESITA-5453)'
);

-- MESITA-5454: trigger functions live in schema internal, never an RPC.
select is_empty(
  $$select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prorettype = 'trigger'::regtype
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')$$,
  'public holds no trigger function: they live in schema internal (MESITA-5454)'
);
select ok(
  not has_schema_privilege('anon', 'internal', 'USAGE')
    and not has_schema_privilege('authenticated', 'internal', 'USAGE'),
  'clients cannot reach schema internal'
);
select throws_ok(
  -- A real place: the entry's Commerce account is stamped first (MESITA-7123).
  $$do $x$
    declare v_place uuid := gen_random_uuid();
    begin
      insert into public.places (id, slug, status, content_status, currency, name)
      values (v_place, 'mesita-5454-story', 'active', 'generating', 'MXN', 'Story Probe');
      insert into public.wallet_entries (consumer_id, place_id, kind, amount_cents, currency, livemode)
      values (null, v_place, 'story', 100, 'mxn', false);
    end $x$ $$,
  '23514', null,
  'a story entry is refused by the kind check (MESITA-4766, MESITA-5454)'
);

select has_function(
  'public', 'place_request_apply',
  array['uuid', 'uuid'],
  'place_request_apply is the idempotent request door'
);

select has_table(
  'public', 'premier_ad_counts',
  'a Premier ad keeps a shown count and an opened count (MESITA-4460)'
);
select has_function(
  'public', 'premier_ad_record',
  array['uuid', 'text'],
  'only a paid Premier place moves its ad counters (MESITA-4460)'
);

select ok(
  exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'places'
       and column_name = 'request_count'
  ),
  'places carries request_count'
);

-- MESITA-2420. A vote at the threshold starts an Enrich run on Render, and the
-- run's one write refuses a profile whose updated_at moved after it started.
-- A vote bumps request_count alone, so it must not stamp updated_at, or one
-- more guest voting mid-run throws the run's profile away.
select ok(
  (select pg_get_triggerdef(t.oid) ~ 'WHEN .*old\.request_count IS DISTINCT FROM new\.request_count'
     from pg_trigger t
    where t.tgrelid = 'public.places'::regclass
      and t.tgname = 'places_set_updated_at'
      and not t.tgisinternal),
  'a vote (request_count alone) does not stamp places.updated_at'
);

select has_table(
  'public', 'place_families',
  'place family vocabulary exists'
);

select is(
  (select count(*)::bigint from public.place_families),
  26::bigint,
  'place family catalog is twenty-five guest families plus Undefined (MESITA-4818)'
);

select is(
  (select label from public.place_families where slug = 'undefined'),
  'Undefined',
  'the leftover family is labelled Undefined'
);

select is(
  (select array_agg(slug order by sort_order) from public.place_families),
  array['restaurants','coffee','drinks','breakfast','brunch','dinner','quick_bite','tacos','seafood','asian','european','fancy','steak','japanese','american','healthy','italian','sushi','pizza','burgers','arabic','sweet','night_out','fun','casino',
        'undefined']::text[],
  'family catalog order is the official twenty-five, Undefined last (MESITA-4820)'
);

-- MESITA-2891: a place's Mesita Families are the Description step's model
-- pick, stored on the place; every Google category is enabled on Mesita or not.
select col_not_null('public', 'catalog_membership', 'enabled',
  'every Google category is enabled on Mesita or not (MESITA-2891)');
select ok(
  (select count(*) from public.catalog_membership where enabled) > 0
  and (select count(*) from public.catalog_membership where not enabled) = 0,
  'catalog_membership is the allow-list: every row is an allowed Google category (MESITA-4576)'
);
select is(
  (select count(*)::int from public.catalog_membership where slug in ('tourist_attraction', 'gas_station', 'hotel')),
  0,
  'a tourist attraction, a gas station and a hotel have no row: not allowed is not stored (MESITA-4576)'
);
select throws_ok(
  $$insert into public.catalog_membership (slug, enabled) values ('mesita_4576_probe', false)$$,
  '23514'::char(5), null::text,
  'a switched-off Google category cannot be stored (MESITA-4576)'
);
select hasnt_table('public', 'place_categories',
  'place_categories is gone: the taxonomy trigger knows the word undefined itself (MESITA-7997)');

select is_empty(
  $$select p.id from public.places p
     where p.family_keys is not null
       and exists (
         select 1 from unnest(p.family_keys) k
          where k not in (select slug from public.place_families)
       )$$,
  'no place carries an orphan family key'
);

select ok(
  exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'places'
       and column_name = 'family_keys'
  ) and exists (
    select 1 from pg_proc where proname = 'place_family_keys'
  ),
  'places.family_keys is stored, and place_family_keys answers it for readers'
);

-- ━━━ MESITA-1857 — the rename, proved by CALLING, not by looking ━━━━━━━━━━━
--
-- `atlas_family_slugs_valid` has a STRING body (`language sql`, `set
-- search_path = ''`), and Postgres does not dependency-track string bodies.
-- A rename that missed it leaves a function that still COMPILES: every SELECT
-- stays perfectly clean and the 42P01 surfaces only when a CHECK constraint
-- CALLS it — that is, on the first INSERT or UPDATE, in production. So
-- has_function would pass against exactly the broken state this guards. These
-- assertions write rows.

select ok(
  (select count(*) from pg_constraint
    where conname = 'places_family_keys_valid'
      and pg_get_constraintdef(oid) like '%atlas_family_slugs_valid%') = 1,
  'the place family CHECK calls atlas_family_slugs_valid (a CHECK stores the function OID, so it does not follow a create-or-replace under a new name); the category one left with its column (MESITA-2891)'
);

-- The other half of the same class: a PL/pgSQL body that still spells the old
-- name compiles too. admin_reset_database and the two seeds are the ones that
-- did; this reads prosrc so the next one cannot hide either.
select is_empty(
  $$select p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and (p.proname ~* 'super_categor' or p.prosrc ~* 'super_categor')$$,
  'no function body still spells super_categor (a string body compiles fine and 42P01s only at call time)'
);

savepoint before_family_write_probe;

-- MESITA-7997: places_taxonomy runs on every write of a place, so an error in
-- it stops all place creation. What each category becomes, on insert and on
-- update: the stored value, or the refusal.
create function pg_temp.category_on_insert(p_category text) returns text
language plpgsql as $$
declare v text;
begin
  insert into public.places (slug, status, content_status, currency, name, category)
  values ('mesita-7997-' || gen_random_uuid(), 'active', 'ready', 'MXN', 'Category Probe', p_category)
  returning category into v;
  return v;
exception when raise_exception then
  return sqlerrm;
end $$;

create function pg_temp.category_on_update(p_category text) returns text
language plpgsql as $$
declare v text; v_id uuid;
begin
  insert into public.places (slug, status, content_status, currency, name, category)
  values ('mesita-7997-' || gen_random_uuid(), 'active', 'ready', 'MXN', 'Category Probe', 'cafe')
  returning id into v_id;
  update public.places set category = p_category where id = v_id returning category into v;
  return v;
exception when raise_exception then
  return sqlerrm;
end $$;

create temp table category_probe (n int, input text, expected text);
insert into category_probe values
  (1, null, 'undefined'),
  (2, '', 'undefined'),
  (3, '   ', 'undefined'),
  (4, 'undefined', 'undefined'),
  (5, 'mexican_restaurant', 'mexican_restaurant'),
  (6, 'Undefined', 'unknown category Undefined'),
  (7, ' undefined ', 'unknown category  undefined '),
  (8, 'not_a_google_type', 'unknown category not_a_google_type');

select is(
  (select array_agg(pg_temp.category_on_insert(input) order by n) from category_probe),
  (select array_agg(expected order by n) from category_probe),
  'a new place: no category reads undefined, an allowed one is kept, any other is refused (MESITA-7997)'
);

select is(
  (select array_agg(pg_temp.category_on_update(input) order by n) from category_probe),
  (select array_agg(expected order by n) from category_probe),
  'a changed place: no category reads undefined, an allowed one is kept, any other is refused (MESITA-7997)'
);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-0000000fa111', 'mesita-1857-probe', 'active', 'generating', 'MXN', 'Family Probe');
update public.place_google set google_name = 'Family Probe' where place_id = '00000000-0000-4000-8000-0000000fa111';

select lives_ok(
  $$update public.places set family_keys = array['dinner', 'coffee']
     where id = '00000000-0000-4000-8000-0000000fa111'$$,
  'a place write survives when a family list is offered'
);

-- MESITA-2827: a place keeps its own Families (1–5, inferred, editable).
select is(
  (select family_keys from public.places
    where id = '00000000-0000-4000-8000-0000000fa111'),
  array['dinner', 'coffee']::text[],
  'a place keeps its own family list'
);

select throws_ok(
  $$update public.places set family_keys = array['not_a_family']
     where id = '00000000-0000-4000-8000-0000000fa111'$$,
  'P0001'::char(5), null::text,
  'an unknown family slug is refused'
);

select is(
  (select family_keys from public.places
    where id = '00000000-0000-4000-8000-0000000fa111'),
  array['dinner', 'coffee']::text[],
  'the refused write left the stored families'
);

select throws_ok(
  'update public.places set family_keys = (select array_agg(slug) from (select slug from public.place_families where slug <> ''undefined'' order by sort_order limit 8) s) where id = ''00000000-0000-4000-8000-0000000fa111''',
  'P0001'::char(5), null::text,
  'an eighth family is refused'
);

select is(
  (select public.place_family_keys(family_keys) from public.places
    where id = '00000000-0000-4000-8000-0000000fa111'),
  array['dinner', 'coffee']::text[],
  'readers get the stored Mesita Families (MESITA-2891)'
);

update public.places set family_keys = null
 where id = '00000000-0000-4000-8000-0000000fa111';

select throws_ok(
  $$update public.places set category = 'not_a_category'
     where id = '00000000-0000-4000-8000-0000000fa111'$$,
  'P0001'::char(5), null::text,
  'an unknown category is refused'
);

select lives_ok(
  'update public.places set tags = array[' ||
    quote_literal((select slug from public.place_tags order by sort_order, slug limit 1)) ||
  '] where id = ''00000000-0000-4000-8000-0000000fa111''',
  'a catalog tag is accepted'
);

select throws_ok(
  $$update public.places set tags = array['not_a_tag']
     where id = '00000000-0000-4000-8000-0000000fa111'$$,
  'P0001'::char(5), null::text,
  'an unknown tag is refused'
);

select col_not_null(
  'public', 'place_google', 'google_tags',
  'place_google.google_tags stores Google atmosphere slugs'
);

select has_column(
  'public', 'place_google', 'google_tags',
  'place_google carries google_tags'
);

update public.places
   set category = 'mexican_restaurant'
 where id = '00000000-0000-4000-8000-0000000fa111';

select is(
  (select public.place_family_keys(family_keys) from public.places
    where id = '00000000-0000-4000-8000-0000000fa111'),
  array['undefined']::text[],
  'a category no longer decides families: none stored reads as Undefined (MESITA-2891)'
);

select lives_ok(
  'update public.places set category = null, tags = array[' ||
    quote_literal((select slug from public.place_tags order by sort_order, slug limit 1)) || ',' ||
    quote_literal((select slug from public.place_tags order by sort_order, slug offset 1 limit 1)) ||
  '] where id = ''00000000-0000-4000-8000-0000000fa111''',
  'several tags are accepted and a blank category is still one category'
);

select is(
  (select category from public.places
    where id = '00000000-0000-4000-8000-0000000fa111'),
  'undefined',
  'a blank category becomes the single category undefined'
);

select is(
  (select cardinality(tags) from public.places
    where id = '00000000-0000-4000-8000-0000000fa111'),
  2,
  'a place keeps more than one tag'
);

rollback to savepoint before_family_write_probe;

-- ━━━ admin_reset_database — the survivor registry ━━━━━━━━━━━━━━━━━━━━━━━━━━

select ok(
  exists (
    select 1 from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname = 'admin_reset_database'
       and p.prosecdef
  ),
  'admin_reset_database exists and is SECURITY DEFINER'
);

-- The function refuses to wipe unless every one of these is registered. The
-- list is duplicated there in PL/pgSQL, so a migration that seeds one and
-- forgets the other turns Reset into a hard error at the worst moment.
select is_empty(
  $$select r from unnest(array[
      'app_config', 'super_admins', 'place_families', 'place_tags'
    ]) r
    where not exists (
      select 1 from public.admin_reset_preserve p where p.table_name = r
    )$$,
  'every survivor admin_reset_database requires is registered in admin_reset_preserve'
);

-- The other direction, derived rather than listed: a registry row naming a
-- table that no longer exists is a rename that only got done on one side, and
-- the renamed table is now in the WIPE set.
select is_empty(
  $$select p.table_name
      from public.admin_reset_preserve p
     where not exists (
       select 1 from pg_class c
         join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public'
          and c.relname = p.table_name
          and c.relkind in ('r', 'p')
     )$$,
  'every admin_reset_preserve row names a live public table (a stale row means the real table gets wiped)'
);

-- MESITA-2759: catalog_membership is the Google-type family map the place
-- taxonomy trigger reads. Reset truncated it once because nobody registered
-- it, and the cloud then refused Create for most restaurants.
select ok(
  exists (select 1 from public.admin_reset_preserve where table_name = 'catalog_membership'),
  'catalog_membership survives admin Reset (MESITA-2759)'
);

select cmp_ok(
  (select count(*)::int from public.catalog_membership),
  '>=',
  150,
  'catalog_membership holds the allowed Google categories, not an emptied table (MESITA-2759, MESITA-4576)'
);

-- MESITA-709: n8n ×3, Serper, and TripAdvisor vault rows are gone. A re-seed
-- of those names is the finding — never print decrypted values.
select is_empty(
  $$select name from vault.secrets
     where name ~* '(n8n|serper|tripadvisor)'$$,
  'vault.secrets has no retired n8n / serper / tripadvisor rows'
);

-- ━━━ MESITA-1892 — the place is the only tenant ━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- THE ACCEPTANCE CRITERION, STATED AS A TEST. The organization layer is not
-- renamed, not parked behind a compatibility view, not left as an unused
-- column — it is gone. 20260915234500 asserts this at the moment it runs; the
-- whole reason this file exists is that a LATER migration can quietly undo an
-- assertion that already passed, and a resurrected tenant layer is exactly the
-- kind of thing a well-meaning migration brings back.
--
-- Extension-owned objects are excluded on purpose: pgTAP itself installs into
-- `public` here, and the claim is about the schema this repo writes.
--
-- MESITA-7443 brought back a NAME over places; MESITA-7556 dropped it again
-- (its two tables and five functions), so the sweeps below allow none.
--
-- THE PATTERN, AND WHY IT IS NOT `%organization%` AND NOT `%org%` EITHER.
-- These three sweeps matched the literal substring `organization` until an
-- audit pointed out that FOUR of the layer's own names sail straight through
-- one: `org_plans`, `org_mesita_pay_enabled`, `claim_place_into_org` and
-- `release_place_from_org`. The layer abbreviated itself and the sweep did not
-- know.
--
-- The obvious widening, `%org%`, is wrong in the other direction — and the
-- third sweep is where it bites, because that one reads FUNCTION BODIES, which
-- are prose as much as SQL. `%org%` condemns a comment that says the lots are
-- "organized by expiry", a country list with Georgia in it, an "organic" menu
-- tag. A sweep that a truthful author cannot satisfy gets deleted, not fixed.
--
-- The layer only ever spelled itself two ways, so that is what the regex
-- matches: the whole word `organization`, or `org`/`orgs` as a COMPLETE TOKEN
-- — fenced on both sides by a separator, where an underscore IS one and a
-- letter is not. `org_plans`, `_from_org` and a bare `org` in prose all fail
-- it; `organic`, `reorganize`, `Georgia` and `morgue` all pass.
--
-- THE FENCE IS SPELLED OUT BY HAND, and `[[:alnum:]]` is deliberately NOT used
-- for it. The first draft of this pattern fenced with `[^[:alnum:]]` and
-- immediately failed on `seed_place_tags`, which seeds the Spanish place tag
-- `'Orgánico'`: under this database's ctype `á` is not alnum, so it counted as
-- a separator and `Org` + `á` read as a complete token. The class below names
-- ASCII letters and digits AND every code point above 0x7F, so an accented
-- letter is a letter — which is the only reading that is true of a schema
-- whose seed data is half in Spanish. The same literal appears in all three
-- sweeps on purpose: a shared helper would be one more thing to keep honest.

select is_empty(
  $$select c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind in ('r', 'p', 'v', 'm', 'f')
       and c.relname ~* '(^|[^A-Za-z0-9\u0080-\uffff])orgs?([^A-Za-z0-9\u0080-\uffff]|$)|organization'
       and not exists (
         select 1 from pg_depend d
          where d.objid = c.oid and d.deptype = 'e'
       )$$,
  'no organization table, view or matview in public, abbreviated or not'
);

select is_empty(
  $$select c.table_name || '.' || c.column_name
      from information_schema.columns c
     where c.table_schema = 'public'
       and c.column_name ~* '(^|[^A-Za-z0-9\u0080-\uffff])orgs?([^A-Za-z0-9\u0080-\uffff]|$)|organization'$$,
  'no table in public carries an organization column (money, guests and access belong to the place)'
);

-- The tables are gone; a function body that still SAYS organization is the
-- same layer surviving as vocabulary, and it is how the next reader learns a
-- concept the product does not have. This is the sweep the token rule above
-- was designed around — a body is prose as much as SQL, and `claim_place_into_org`
-- was invisible to the old one while "organized" would have been condemned by
-- the naive fix.
select is_empty(
  $$select p.proname
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.prosrc ~* '(^|[^A-Za-z0-9\u0080-\uffff])orgs?([^A-Za-z0-9\u0080-\uffff]|$)|organization'
       and not exists (
         select 1 from pg_depend d
          where d.objid = p.oid and d.deptype = 'e'
       )$$,
  'no function body in public mentions an organization'
);

-- Both layers, named. The sweep above would catch any of them, but it fails
-- saying "one organization relation survived"; this one fails saying WHICH,
-- and it is also the only place in the repo that writes down what the layer
-- consisted of, for whoever reads this file after the migration scrolls away.
select is_empty(
  $$select t from unnest(array[
      'public.organization_members',
      'public.organization_invites', 'public.organization_guest_customers',
      'public.organization_payment_accounts',
      'public.organizations', 'public.organization_places'
    ]) t
    where to_regclass(t) is not null$$,
  'the organization layers'' tables stay dropped'
);

-- WHAT THE ORGANIZATION TABLES WERE PROVING went with them. MESITA-1892
-- re-pointed the EF-only posture, the place scoping and the one-live-
-- membership rule onto place_payment_accounts, place_guest_customers,
-- place_api_keys, credit_lots, partner_memberships and place_members.
-- MESITA-2091 dropped all six (First Stage takes no money and has no place
-- members), so those assertions went with their tables; the First Stage
-- section below asserts the tables are gone instead.

-- ━━━ MESITA-2091 — the First Stage cut ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
--
-- Pato, 2026-10-10: "kill the unused supabase tables / kill the unused
-- supabase columns". First Stage is Citywide Catalog · Discovery Engines ·
-- Reservations Agent. These assertions write down what the cut removed, for
-- the same reason the organization block above does: a later migration that
-- quietly brings one back is exactly what this file exists to catch.
--
-- Every set below is NAMED, not derived: the claim is "these specific things
-- are gone", and a derived set cannot name what it never saw. to_regclass /
-- information_schema are used rather than ::regclass casts, which raise on a
-- missing relation and take the whole file down.

select is_empty(
  $$select t from unnest(array[
      'classes', 'consumer_connectors', 'consumer_invite_codes', 'consumer_plans',
      'consumer_review_claims', 'consumer_subscriptions', 'credit_gift_redeem_events',
      'credit_gifts', 'credit_ledger', 'credit_lots', 'favorites', 'managers',
      'membership_plans', 'partner_memberships', 'place_api_keys',
      'place_field_proposals', 'place_guest_customers',
      -- place_payment_accounts is back (MESITA-3296: the place's Stripe account);
      -- place_members is back as the renamed place_managers (MESITA-5450).
      'place_plans', 'place_strikes',
      'place_subscriptions', 'place_verifications', 'stripe_events',
      'ticket_check_events', 'ticket_reports', 'ticket_reviews',
      'visit_ticket_payments', 'visit_tickets'
    ]) t
    where to_regclass('public.' || t) is not null$$,
  'every Second Stage table is dropped (claims, members, verification, plans, memberships, tickets, Credits, Stripe, classes, favorites)'
);

select is_empty(
  $$select table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public'
       and (
         (table_name = 'places' and column_name in (
           'listing_type', 'plan', 'fiscal_type', 'segmentation_basic_enabled',
           'segmentation_advanced_enabled', 'welcome_free_rate', 'welcome_premium_rate',
           'free_rate', 'premium_rate', 'monthly_promo_cap', 'discount_cap_cents',
           'staff_channel_pinged_at', 'first_ticket_honored_at', 'plan_live_at',
           'strike_count', 'last_strike_at', 'promo_paused_until', 'plan_forfeited_at',
           'check_pin', 'reward_lane_pending_review_at', 'claimed_by', 'claimed_at',
           'claim_reviewed_at', 'claim_reviewed_by', 'partnered', 'legal_name', 'rfc',
           'stripe_billing_customer_id'))
         or (table_name in ('places', 'place_google', 'place_foursquare', 'place_enrichment', 'place_settings') and column_name in (
           'whatsapp_pr_urls', 'instagram_pr_urls', 'google_business_url',
           'google_visitor_count', 'mesita_stars_overall', 'mesita_stars_food',
           'mesita_stars_service', 'mesita_stars_ambience', 'mesita_stars_value',
           'mesita_review_count', 'mesita_visitor_count', 'description_es',
           'order_channel', 'order_target', 'orders_enabled', 'mesita_pay_enabled',
           'credits_enabled', 'pickup_orders_enabled', 'delivery_orders_enabled'))
       )$$,
  'the place tables keep no Second Stage column (plan, listing, rates, strikes, claims, fiscal identity, Mesita reviews, orders, Pay, Credits)'
);

-- The other half of the same claim, on the 1:1 tables. `currency` is
-- deliberately NOT here: it still formats the consumer price range.
select is_empty(
  $$select column_name from information_schema.columns
     where table_schema = 'public' and table_name in ('place_google', 'place_foursquare', 'place_enrichment', 'place_settings')
       and column_name in (
         'listing_type', 'plan', 'fiscal_type', 'segmentation_basic_enabled',
         'segmentation_advanced_enabled', 'welcome_free_rate', 'welcome_premium_rate',
         'free_rate', 'premium_rate', 'monthly_promo_cap', 'discount_cap_cents',
         'staff_channel_pinged_at', 'first_ticket_honored_at', 'plan_live_at',
         'strike_count', 'last_strike_at', 'promo_paused_until', 'plan_forfeited_at',
         'reward_lane_pending_review_at', 'whatsapp_pr_urls', 'instagram_pr_urls',
         'google_business_url', 'google_visitor_count', 'mesita_stars_overall',
         'mesita_stars_food', 'mesita_stars_service', 'mesita_stars_ambience',
         'mesita_stars_value', 'mesita_review_count', 'mesita_visitor_count',
         'description_es', 'order_channel', 'order_target', 'orders_enabled',
         'mesita_pay_enabled')$$,
  'the 1:1 place tables carry no Second Stage column'
);

-- Function bodies are strings, so every one of these would have survived its
-- tables and 42P01'd on its next call.
select is_empty(
  $$select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in (
         'apply_ticket_credits', 'spend_credits', 'create_credit_lot',
         'create_credit_gift', 'cancel_credit_gift', 'redeem_credit_gift',
         'reverse_credit_lot', 'get_credit_liability', 'get_credit_spend_report',
         'sweep_expired_credit_lots', 'credit_lots_place_immutable',
         'record_visit_tenders', 'visit_tickets_enforce_tender_sum_on_reveal',
         'refresh_place_mesita_reviews', 'tg_ticket_reviews_refresh_place',
         'claim_place', 'release_place', 'mark_place_claim_reviewed')$$,
  'every function that served a dropped table is dropped (a string body outlives its table and fails at call time)'
);

select is_empty(
  $$select t.typname from pg_type t
     where t.typnamespace = 'public'::regnamespace
       and t.typname in (
         'ticket_state', 'story_state', 'member_role', 'verification_method',
         'verification_state', 'field_proposal_status', 'plan', 'listing_type',
         'place_fiscal_type')$$,
  'every Second Stage enum is dropped (content_state, place_state and reservation_state stay)'
);

-- A job pointed at a dropped function errors every hour, forever, and nothing
-- else reads cron.job.
select is_empty(
  $$select jobname from cron.job where jobname = 'sweep-expired-credit-lots'$$,
  'the Credits expiry sweep is unscheduled'
);

-- MESITA-2424. The stage path is retired: no poller job, no poller, no queue.
-- A job pointed at a dropped function errors every tick, forever.
select ok(
  not exists (select 1 from cron.job where jobname = 'run-place-enrichment-stages')
    and to_regprocedure('public.run_place_enrichment_stages()') is null
    and to_regclass('public.place_research') is null,
  'the enrichment stage poller, its cron job and place_research are gone'
);

-- MESITA-6196: no client writes place-images (admin uploads run through Edge
-- Functions with the service role), the menu buckets are gone, and with the
-- nine *_admin_* policies went the client's EXECUTE on is_super_admin().
select is_empty(
  $$select polname from pg_policy
     where polrelid = 'storage.objects'::regclass
       and (polname like 'place\_images\_admin\_%' or polname like 'menu\_%')$$,
  'no place-bucket write policy and no menu policy survives'
);

select is_empty(
  $$select polname from pg_policy
     where polrelid = 'storage.objects'::regclass
       and (polname like '%member_or_admin%' or polname like 'ticket_proofs%')$$,
  'no member_or_admin or ticket-proofs storage policy survives'
);

select is_empty(
  $$select id from storage.buckets where id = 'ticket-proofs'$$,
  'the ticket-proofs bucket is gone (MESITA-2131)'
);

-- MESITA-2424. The janitor closes runs on a grace window alone; a body that
-- still names the dropped queue would fail every five minutes.
select ok(
  (select prosrc not like '%place_research%'
     from pg_proc where oid = 'public.place_enrichment_runs_close_stale()'::regprocedure),
  'place_enrichment_runs_close_stale no longer reads place_research'
);

-- Me › Notifications (MESITA-2080) is kept; its visit-ticket coupling is not.
-- The CHECK must admit what notification-row.tsx NOTIFICATION_KINDS (the
-- reservation kinds and credit_ready, MESITA-3293)
-- renders and refuse the retired ticket kinds — proved by writing rows.
select hasnt_column(
  'public', 'consumer_notifications', 'ticket_id',
  'consumer_notifications.ticket_id is gone (a notification is no longer about a visit ticket)'
);

savepoint before_notification_probe;

insert into auth.users (id) values ('00000000-0000-4000-8000-0000000a2091');
insert into public.consumers (id) values ('00000000-0000-4000-8000-0000000a2091');

select lives_ok(
  $$insert into public.consumer_notifications (consumer_id, kind)
    values ('00000000-0000-4000-8000-0000000a2091', 'reservation'),
           ('00000000-0000-4000-8000-0000000a2091', 'booking')$$,
  'consumer_notifications accepts the two reservation kinds Me › Notifications renders'
);

select throws_ok(
  $$insert into public.consumer_notifications (consumer_id, kind)
    values ('00000000-0000-4000-8000-0000000a2091', 'bill')$$,
  '23514'::char(5), null::text,
  'consumer_notifications refuses the retired ticket kinds (bill, review)'
);

rollback to savepoint before_notification_probe;


-- ━━━ The schema residue is gone (MESITA-2145) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
--
-- What the First Stage cut and the dead-code sweep left with no reader:
-- the name history, the per-place schedule, eight place fields, a handful of
-- small columns, five enum labels and the dead app_config keys.

select is(
  (select count(*)::bigint from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('queue_due_place_enrichments', 'place_name_history_capture')),
  0::bigint,
  'the schedule queue and the name-history trigger function are gone'
);

select is(
  (select count(*)::bigint from information_schema.columns
    where table_schema = 'public'
      and (table_name, column_name) in (
        ('places', 'vibe'), ('places', 'email'),
        ('places', 'country'), ('places', 'details'),
        ('places', 'editorial_summary'), ('places', 'established_year'),
        ('places', 'executive_chef'), ('places', 'facebook_rating'),
        ('places', 'enrich_every_days'), ('places', 'enrich_mode'),
        ('places', 'enrich_next_at'),
        ('consumer_notifications', 'state'), ('consumer_notifications', 'resolved_at'),
        ('consumers', 'country'), ('super_admins', 'phone'),
        ('place_tags', 'section'), ('reservations', 'completed_at'))),
  0::bigint,
  'the seventeen residue columns are gone'
);

select is(
  (select array_agg(enumlabel::text order by enumsortorder) from pg_enum
    where enumtypid = 'public.place_state'::regtype),
  array['active', 'paused', 'archived', 'building'],
  'place_state is active / paused / archived / building (a new place builds hidden, MESITA-6926)'
);

select is(
  (select array_agg(enumlabel::text order by enumsortorder) from pg_enum
    where enumtypid = 'public.content_state'::regtype),
  array['generating', 'ready', 'failed'],
  'content_state is generating / ready / failed (queued is gone)'
);

select is(
  (select array_agg(enumlabel::text order by enumsortorder) from pg_enum
    where enumtypid = 'public.reservation_state'::regtype),
  array['pending', 'confirmed', 'declined', 'cancelled', 'unreachable', 'unresolved'],
  'reservation_state has no no_show'
);

select ok(
  (select pg_get_expr(polqual, polrelid) !~ '(lead|queued)'
     from pg_policy
    where polrelid = 'public.places'::regclass
      and polname = 'places_select_public_visible'),
  'places_select_public_visible exists and names no retired label'
);

-- readPlaces' guestVisible applies this rule by hand to the service-role
-- guest reads (GUEST_VISIBLE_STATE, _shared/places/place-read.ts, MESITA-6247):
-- change both together.
select is(
  (select pg_get_expr(polqual, polrelid)
     from pg_policy
    where polrelid = 'public.places'::regclass
      and polname = 'places_select_public_visible'),
  '(status = ''active''::place_state)',
  'places_select_public_visible is status = active, the rule readPlaces guestVisible copies'
);

select ok(
  (select not (reservations_config ?| array['disabled', 'priority', 'attempts'])
      and reservations_config #> '{testCall,consumerNumber}' is null
      and not (models_config ?| array['supabase', 'ojo'])
      and models_config #> '{memo,perplexity}' is null
      and not (memo_config ?| array['provider', 'openaiModel', 'webGrounding', 'perplexityModel'])
      -- MESITA-2923: the rails engine's whole `catalog` section.
      -- `social` is live (Admin › Discovery's Social card, MESITA-5588/5601;
      -- MESITA-6453), so it is not on this list.
      and not (discovery_config ?| array['slotting', 'catalog'])
      -- MESITA-2337: the deck's keys (MESITA-2328), `catalog.ranking`
      -- (MESITA-2327) and the operator `filters` have no reader.
      and not (discovery_config ?| array['filters', 'swipe', 'engines', 'weights', 'weightsByMode'])
      and discovery_config #> '{catalog,ranking}' is null
      -- MESITA-2431: `params` holds only what normalizeSignalParams reads;
      -- the first calibration's keys (MESITA-2347) are gone from the row.
      -- MESITA-2439 added `selected` (Selected's value for other places).
      -- MESITA-2687: the weights table and the dead map keys are gone.
      -- MESITA-2703: Area's four sources replaced the stops, googleFill,
      -- Proximity's stored reach and Selected; MESITA-2909 brought
      -- `params.proximity` back with `halfKm` alone (MESITA-2972), so
      -- `params` holds Proximity and Popularity only.
      -- MESITA-4153 added `shuffle` (its `variety` left with MESITA-4463); MESITA-4454 added the recipe rows
      -- (`recipes`) and the merge and shuffle settings (`mix`); MESITA-7432
      -- replaced both with the feed table (`feeds`), and they stay unread
      -- until a migration deletes them.
      and (coalesce(discovery_config -> 'params', '{}'::jsonb) - 'proximity' - 'shuffle' - 'recipes' - 'mix' - 'feeds') = '{}'::jsonb
      and not (coalesce(discovery_config -> 'map', '{}'::jsonb)
             ?| array['supers', 'reloadMinKm', 'reloadMinSec', 'pinCount',
                      'googleFill', 'googlePlaces', 'mapGooglePlaces', 'mesitaPlaces',
                      -- MESITA-2721/2722/2724: the reviews minimum and the
                      -- two Area exponents are retired.
                      'googleMinReviews', 'proximityWeight', 'popularityWeight',
                      -- MESITA-2872: Google Nearby is gone from Area.
                      'googlePopular', 'googleClosest',
                      -- MESITA-3086: the radius is the screen's.
                      'radiusKm', 'popularityFloor',
                      -- MESITA-7415: no minimum of any kind.
                      'minRating', 'minReviews', 'minPopularity'])
      and discovery_config #> '{name,popularityFloor}' is null
      -- MESITA-7428: the likes preview takes no number.
      and not (coalesce(discovery_config -> 'social', '{}'::jsonb)
             ?| array['halfLifeHours', 'followerCap', 'unknownFollowers'])
      -- MESITA-3086: the Map's own Popularity root is a number when present.
      and coalesce(jsonb_typeof(discovery_config #> '{map,popularityRoot}'), 'number') = 'number'
      -- MESITA-2702: no Name reviews floor (`general.minReviews`).
      and discovery_config #> '{general,minReviews}' is null
      -- MESITA-2767: the Search bar's always-on family switches.
      and discovery_config #> '{name,fast,supers}' is null
      and discovery_config #> '{name,deep,supers}' is null
      and (coalesce(discovery_config #> '{params,proximity}', '{}'::jsonb) - 'halfKm' - 'exponent') = '{}'::jsonb
      -- MESITA-6531: the Foursquare factor (MESITA-6210) is on no lane, and
      -- the retired monthly-cap switch (MESITA-6329) is gone.
      and not exists (select 1 from jsonb_each(coalesce(discovery_config #> '{params,recipes}', '{}'::jsonb)) e(k, v)
                       where jsonb_typeof(v) = 'object' and v ? 'foursquareFactor')
      and not (reservations_config ? 'unlimitedReservations')
      and not (enrichment_config ? 'atlasPerRunCostCapUsd')
      -- MESITA-2831: the Atlas prefix is gone from every Enrichment key.
      and not exists (select 1 from jsonb_object_keys(enrichment_config) k where k like 'atlas%')
     from public.app_config where id = 1),
  'no dead app_config key survives'
);

-- ━━━ MESITA-2995 / MESITA-5423 — Premier: Upgrade days only ━━━
-- A place is never billed (MESITA-5423): its level is the running Upgrade
-- days' tier (place_manual_premier, bought by a guest or given by Mesita).
-- The business plan (pledges, paid periods) and Mesita's fee invoice are gone;
-- no client reads or writes what is left.
select ok(
  (select relrowsecurity from pg_class where oid = 'public.consumer_stripe_customers'::regclass)
    and not has_table_privilege('authenticated', 'public.consumer_stripe_customers', 'SELECT')
    and not has_function_privilege('anon', 'public.premier_add_days(uuid, smallint, integer, text, text, text)', 'EXECUTE')
    and (select relrowsecurity from pg_class where oid = 'public.place_manual_premier'::regclass)
    and not has_table_privilege('anon', 'public.place_manual_premier', 'SELECT')
    and not has_table_privilege('authenticated', 'public.place_manual_premier', 'SELECT'),
  'Upgrade days and Premier customers are EF-only; premier_add_days is service-role only'
);

select is_empty(
  $$select t from unnest(array[
      'public.place_backings', 'public.place_premier_periods',
      'public.place_fee_invoices', 'public.place_fee_lines'
    ]) t
    where to_regclass(t) is not null
    union all
    select f from unnest(array[
      'public.premier_claim(uuid, uuid, text, text, integer, integer, integer, integer, text, text, text, boolean)',
      'public.premier_settle(uuid, text, text)', 'public.premier_make_payer(uuid, text)',
      'public.premier_begin_renewal(uuid)', 'public.premier_end_mesita_days(uuid, text)',
      'public.premier_tier_rank(text)', 'public.place_fee_claim(uuid, boolean, text, integer, integer, interval)'
    ]) f
    where to_regprocedure(f) is not null$$,
  'the business plan and the fee invoice are dropped, tables and RPCs (MESITA-5423)'
);

select is_empty(
  $$select table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public'
       and (table_name, column_name) in (('place_payment_accounts', 'fee_hold'), ('place_payment_accounts', 'fee_hold_at'),
                                         ('place_payment_accounts', 'fee_customer_id'), ('wallet_payments', 'fee_billed_cents'),
                                         ('wallet_purchases', 'fee_billed_cents'))$$,
  'no fee hold, fee customer or billed fee column survives (MESITA-5423)'
);

select is_empty(
  $$select table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public'
       and (table_name, column_name) in (('pay_codes', 'draft_bill_cents'), ('pay_codes', 'draft_tip_cents'),
                                         ('pay_codes', 'draft_step'), ('pay_codes', 'draft_at'),
                                         ('place_settings', 'guest_check'))
    union all
    select 'pay_code_draft' where to_regprocedure('public.pay_code_draft(text, integer, integer, text, timestamptz)') is not null$$,
  'Pay Bill''s typed draft and the per-place guest check are gone (MESITA-6421)'
);

-- MESITA-6215: premier_tier is the level (boost_tier dropped, MESITA-6420).
select has_column(
  'public', 'places', 'premier_tier',
  'places carries premier_tier'
);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000002995', 'mesita-2995-probe', 'active', 'generating', 'USD', 'Premier Probe');
update public.place_google set google_name = 'Premier Probe' where place_id = '00000000-0000-4000-8000-000000002995';

select premier_add_days('00000000-0000-4000-8000-000000002995', 2::smallint, 30, 'admin', 'probe@mesita.ai', 'probe-2995-a');

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000002995'),
  2::smallint,
  'Upgrade days: Premier Max at once'
);

select is(
  premier_add_days('00000000-0000-4000-8000-000000002995', 1::smallint, 1, 'admin', 'probe@mesita.ai', 'probe-2995-b') ->> 'result',
  'ok',
  'a second Upgrade queues behind the running one instead of being refused'
);

select throws_ok(
  $$insert into public.place_manual_premier (place_id, tier, starts_at, ends_at)
    values ('00000000-0000-4000-8000-000000002995', 1, now(), now() + interval '1 day')$$,
  '23P01', null,
  'two Upgrade rows of one place never overlap'
);

-- When the days end, the cron puts the level back to none. Both rows move
-- back by the same 400 days, so they stay back to back and never overlap.
update public.place_manual_premier set starts_at = starts_at - interval '400 days', ends_at = ends_at - interval '400 days'
 where place_id = '00000000-0000-4000-8000-000000002995';
select place_premiers_recompute_due();

select is(
  (select premier_tier from public.places where id = '00000000-0000-4000-8000-000000002995'),
  0::smallint,
  'with no Upgrade days running the place has no Premier level'
);

-- ━━━ MESITA-3041 — Premier is two levels: 10X is refused everywhere ━━━
select is(
  premier_add_days('00000000-0000-4000-8000-000000002995', 3::smallint, 1, 'admin', 'probe@mesita.ai', 'probe-2995-c') ->> 'code',
  'tier_invalid',
  'Upgrade days take tier 1 (Pro) or 2 (Max), never 3'
);

select throws_ok(
  $$update public.places set premier_tier = 3 where id = '00000000-0000-4000-8000-000000002995'$$,
  '23514', null,
  'places.premier_tier stops at 2 (Max)'
);

select is(
  (select count(*)::int from pg_constraint
    where conname = 'places_premier_tier_check'
      and pg_get_constraintdef(oid) !~ '10x|<= 3'),
  1,
  'the tier check exists by name and does not allow 10X'
);

-- ━━━ Google categories (MESITA-2827, MESITA-2836); families are stored (MESITA-2891) ━━━

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000002790', 'mesita-2790-probe', 'active', 'ready', 'MXN', 'Families Probe');
update public.place_google set google_name = 'Families Probe' where place_id = '00000000-0000-4000-8000-000000002790';

-- The first Google category is the shown category; with no stored families
-- the view reads Undefined, whatever the categories (MESITA-2891).
update public.place_google
   set google_types = (select jsonb_agg(slug) from (
         select slug from public.catalog_membership order by slug limit 2) s)
 where place_id = '00000000-0000-4000-8000-000000002790';

select is(
  (select array[p.category, public.place_family_keys(p.family_keys)::text]
     from public.places p
    where p.id = '00000000-0000-4000-8000-000000002790'),
  (select array[g.google_types ->> 0, '{undefined}']
     from public.place_google g where g.place_id = '00000000-0000-4000-8000-000000002790'),
  'the first Google category is the shown category, and no stored families read as Undefined'
);

select throws_ok(
  $$update public.place_google set google_types = '["not_a_google_type"]'::jsonb
     where place_id = '00000000-0000-4000-8000-000000002790'$$,
  'P0001',
  'unknown google category',
  'a Google category outside catalog_membership is refused'
);

update public.place_google
   set google_source_types = '["mexican_restaurant","point_of_interest","restaurant","bar","cafe"]'::jsonb
 where place_id = '00000000-0000-4000-8000-000000002790';
select is(
  (select google_types from public.place_google where place_id = '00000000-0000-4000-8000-000000002790'),
  '["mexican_restaurant","restaurant","bar","cafe"]'::jsonb,
  'the Google categories are Google''s own types kept to the catalog, all of them, primary first (MESITA-2836)'
);

-- ━━━ MESITA-2804: a place left enriching by a dead run is put back ━━━━━━━━━
-- Last in the file on purpose: the forced sweep below resets EVERY probe
-- still 'generating', including the ones above.

select ok(
  (select active from cron.job where jobname = 'unstick-enriching-places'
      and command like '%public.place_enrichment_unstick()%'),
  'the enriching sweep is scheduled and active'
);

insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000002804', 'mesita-2804-enriched', 'active', 'generating', 'USD', 'Unstick Enriched Probe'),
  ('00000000-0000-4000-8000-000000002805', 'mesita-2804-never', 'building', 'generating', 'USD', 'Unstick Never Probe');
update public.place_google set google_name = 'Unstick Enriched Probe' where place_id = '00000000-0000-4000-8000-000000002804';
update public.place_enrichment set enriched_at = now() - interval '3 days' where place_id = '00000000-0000-4000-8000-000000002804';
update public.place_google set google_name = 'Unstick Never Probe' where place_id = '00000000-0000-4000-8000-000000002805';
update public.place_enrichment set enriched_at = null where place_id = '00000000-0000-4000-8000-000000002805';

-- MESITA-6599: a new run on a place whose last run row is older than the
-- bound. Render writes the new run's row only at its end, so the sweep must
-- time the stall from the claim, not from that old row.
insert into public.places (id, slug, status, content_status, currency, name) values
  ('00000000-0000-4000-8000-000000006599', 'mesita-6599-rerun', 'active', 'ready', 'USD', 'Unstick Rerun Probe');
update public.place_enrichment set enriched_at = null where place_id = '00000000-0000-4000-8000-000000006599';
insert into public.place_enrichment_runs
  (place_id, trigger_key, seeded_by, entry_stage, started_at, ended_at, outcome, stage_reached)
values
  ('00000000-0000-4000-8000-000000006599', 'manual', 'render', 'first',
   now() - interval '3 days', now() - interval '3 days', 'failed', 'failed');
update public.places set content_status = 'generating' where id = '00000000-0000-4000-8000-000000006599';

do $$ begin perform public.place_enrichment_unstick(); end $$;
select is(
  (select content_status::text from public.places where id = '00000000-0000-4000-8000-000000002804'),
  'generating',
  'a place enriching for less than the bound is left alone (a live run is never swept)'
);
select is(
  (select content_status::text || ' ' || (select count(*) from public.place_enrichment_runs r
                                            where r.place_id = p.id and r.seeded_by = 'unstick')
     from public.places p where p.id = '00000000-0000-4000-8000-000000006599'),
  'generating 0',
  'a live run on a place whose last run row is older than the bound is not swept (MESITA-6599)'
);

-- Every row here was written this transaction, so a negative bound stands in
-- for "older than the bound".
select cmp_ok(
  public.place_enrichment_unstick(interval '-1 second'), '>=', 2,
  'the forced sweep resets the stuck places'
);
select is(
  (select content_status::text from public.places where id = '00000000-0000-4000-8000-000000002804'),
  'ready',
  'a stuck place enriched before goes back to ready'
);
select is(
  (select content_status::text from public.places where id = '00000000-0000-4000-8000-000000002805'),
  'ready',
  'a stuck place never enriched goes back to ready on its quick profile (MESITA-6926)'
);
select is(
  (select status::text from public.places where id = '00000000-0000-4000-8000-000000002805'),
  'active',
  'a stuck first build is published: a new place is never left hidden (MESITA-6926)'
);
select is(
  (select count(*)::int from public.place_enrichment_runs
     where place_id = '00000000-0000-4000-8000-000000002805'
       and outcome = 'abandoned' and seeded_by = 'unstick'),
  1,
  'a stuck place never enriched leaves one abandoned run, so views count the dead run (MESITA-6598)'
);
select is(
  (select count(*)::int from public.place_enrichment_runs
     where place_id = '00000000-0000-4000-8000-000000002804' and seeded_by = 'unstick'),
  0,
  'a stuck place enriched before leaves no run row (MESITA-6598)'
);

select has_index(
  'public', 'wallet_purchases', 'wallet_purchases_consumer_place_idx',
  array['consumer_id', 'place_id'],
  'a guest offer list finds purchases by guest and place (MESITA-4208)'
);
select has_index(
  'public', 'wallet_payments', 'wallet_payments_consumer_place_idx',
  array['consumer_id', 'place_id'],
  'a guest offer list finds visits by guest and place (MESITA-4208)'
);

select hasnt_table('public', 'sign_in_calls',
  'sign_in_calls is gone (MESITA-4318: phone sign-in is a text code only)');
select hasnt_table('public', 'sign_in_codes',
  'sign_in_codes is gone (dropped with the call path, 20261109010000)');

-- MESITA-6517: Welcome's switch column is dropped (its readers left in MESITA-6514).
select hasnt_column('public', 'place_settings', 'voucher_welcome', 'place_settings.voucher_welcome is gone (MESITA-6517)');
-- MESITA-7494: the rest of the Welcome voucher left the schema.
select is(
  (select count(*)::integer from information_schema.columns
    where table_schema = 'public'
      and (table_name, column_name) in (('cashback_defaults', 'welcome_bonus_bps'), ('cashback_defaults', 'welcome_price_mult'),
                                        ('wallet_purchases', 'welcome_phone_hash')))
  + (select count(*)::integer from pg_constraint where conname = 'wallet_purchases_voucher_check' and pg_get_constraintdef(oid) like '%welcome%')
  + (select count(*)::integer from pg_proc where proname = 'wallet_open_purchase' and prosrc ilike '%welcome%'),
  0, 'no column, voucher key or buy rule names Welcome (MESITA-7494)');

-- MESITA-7211: a typed number is not proof of ownership, so it never blocks another sign-up.
select is_empty(
  $$ select 1 from pg_index i
       join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
      where i.indrelid = 'public.consumers'::regclass and i.indisunique
        and a.attname = 'phone' and i.indnatts = 1 $$,
  'consumers.phone has no unique key (MESITA-7211)');

-- MESITA-7891: MAINTAIN is VACUUM, ANALYZE, REINDEX, CLUSTER, REFRESH and LOCK TABLE.
select is_empty(
  $$ select n.nspname, c.relname, a.grantee::regrole
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join lateral aclexplode(c.relacl) a
      where n.nspname in ('public', 'internal')
        and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and a.privilege_type = 'MAINTAIN'
        and a.grantee in ('anon'::regrole, 'authenticated'::regrole) $$,
  'no client role can lock, vacuum or reindex a public or internal table (MESITA-7891)');

select * from finish();

rollback;
