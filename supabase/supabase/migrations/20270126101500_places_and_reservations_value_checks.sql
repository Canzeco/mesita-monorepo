-- MESITA-6197 — the database refuses values that mean nothing, and a policy
-- that said nothing says it.
--
-- 1. places.currency, lat, lng and timezone had no CHECK; reservations
--    .reported_verdict and .cancelled_by were free text. A bad value never
--    failed at the door: a place at latitude 400 or in time zone 'Mars/Base'
--    broke every reader later.
--      * currency: ISO 4217 upper case, like every other place-side and
--        credit-side column (place_credit_lines, credit_limit_defaults,
--        loyalty_cards_contracts already CHECK '^[A-Z]{3}$').
--        Decision (casing): the credit side keeps upper case and the wallet
--        side (wallet_*, pay_bills, partner_commissions) keeps lower case, as
--        Stripe sends it. The conversion lives at the boundary
--        (wallet_place_outstanding(place, lower(currency))). Lower-casing the
--        credit side would rewrite the frozen terms of signed credit lines and
--        the signed Credit Account rows (the frozen-terms trigger refuses it,
--        and a signature is legal record), and re-cast ~50 functions on the
--        money paths; the casing is now checked on every table instead.
--      * lat -90..90 and lng -180..180 (numeric(9,6) alone allows ±999).
--      * timezone: a name in pg_timezone_names (or null), through
--        public.is_timezone_name().
--      * reported_verdict: confirmed, counter_offer, declined, unreachable,
--        wrong_number, machine (ReportedVerdict in reservation-doc.ts).
--        cancelled_by: consumer, business, agent (CancelledBy there).
--    Production holds no row that breaks any of them (checked before this
--    migration, 2026-12-05); each is added NOT VALID and then validated, so
--    the table lock is short and a failed validate names the row set.
--
-- 2. places_select_public_visible read "status = 'active' and content_status in
--    (every label content_state has)": the second clause is always true
--    (content_status is NOT NULL and the enum is ready, generating, failed).
--    Dropped: the policy reads status = 'active', today's behaviour. Hiding
--    places that are not 'ready' is a product choice and is not made here.
--
-- Idempotent: constraints are added only when missing; the policy is dropped
-- and re-created. Rollback: drop the six constraints and
-- public.is_timezone_name(text); re-create the policy with the old clause.

-- ━━━ 1. the name check for time zones ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.is_timezone_name(p_name text)
 returns boolean
 language sql
 stable
 security definer
 set search_path to 'pg_catalog'
as $function$
  select p_name is null or exists (select 1 from pg_catalog.pg_timezone_names z where z.name = p_name)
$function$;
revoke all on function public.is_timezone_name(text) from public, anon, authenticated;
grant execute on function public.is_timezone_name(text) to service_role;
comment on function public.is_timezone_name(text) is
  'MESITA-6197: true when the text is null or an IANA name Postgres knows (pg_timezone_names). The places_timezone_known check calls it.';

-- ━━━ 2. places ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $checks$
begin
  -- contract-drop-ok: unused tightening: production holds no row outside these ranges, and the writers (Google and address enrichment, the place editors) write ISO upper-case codes, in-range coordinates and Google's IANA names
  if not exists (select 1 from pg_constraint where conrelid = 'public.places'::regclass and conname = 'places_currency_iso') then
    alter table public.places add constraint places_currency_iso check (currency ~ '^[A-Z]{3}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.places'::regclass and conname = 'places_lat_range') then
    alter table public.places add constraint places_lat_range check (lat is null or lat between -90 and 90) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.places'::regclass and conname = 'places_lng_range') then
    alter table public.places add constraint places_lng_range check (lng is null or lng between -180 and 180) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.places'::regclass and conname = 'places_timezone_known') then
    alter table public.places add constraint places_timezone_known check (public.is_timezone_name(timezone)) not valid;
  end if;
end
$checks$;

alter table public.places validate constraint places_currency_iso;
alter table public.places validate constraint places_lat_range;
alter table public.places validate constraint places_lng_range;
alter table public.places validate constraint places_timezone_known;

-- ━━━ 3. reservations ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $checks$
begin
  -- contract-drop-ok: unused tightening: the reservation engine writes only the values ReportedVerdict and CancelledBy name (reservation-doc.ts validates them before every write)
  if not exists (select 1 from pg_constraint where conrelid = 'public.reservations'::regclass and conname = 'reservations_reported_verdict_known') then
    alter table public.reservations add constraint reservations_reported_verdict_known
      check (reported_verdict is null or reported_verdict in ('confirmed', 'counter_offer', 'declined', 'unreachable', 'wrong_number', 'machine')) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.reservations'::regclass and conname = 'reservations_cancelled_by_known') then
    alter table public.reservations add constraint reservations_cancelled_by_known
      check (cancelled_by is null or cancelled_by in ('consumer', 'business', 'agent')) not valid;
  end if;
end
$checks$;

alter table public.reservations validate constraint reservations_reported_verdict_known;
alter table public.reservations validate constraint reservations_cancelled_by_known;

-- ━━━ 4. the policy that says what it means ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

drop policy if exists places_select_public_visible on public.places;
create policy places_select_public_visible on public.places
  for select to anon, authenticated
  using (status = 'active'::public.place_state);
