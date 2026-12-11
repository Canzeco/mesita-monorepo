-- MESITA-6630 (follow-up of MESITA-6612): a place_creation_payments row
-- names the door that opened it. `consumer_id is null` alone cannot say "the
-- guest web's anonymous Add a place": consumer_id is ON DELETE SET NULL, so a
-- deleted guest's row is null too. #6450 told them apart by reading the row's
-- Stripe session on every anonymous poll; this column replaces that read.
--
--   anonymous  true only for a row consumer-place-create-anonymous-start
--              opened (place_create_open p_anonymous := true); every other
--              row, and every row opened before this migration, is false.
--              An anonymous row never names a guest (check below), and
--              deleting a guest leaves its rows false.
--
-- No backfill: rows opened before this migration stay false, so
-- consumer-place-create-anonymous-get answers 404 for them (the cron still
-- moves and creates them). place_create_open keeps one signature (no
-- overload): p_anonymous is added last with default false, so every call made
-- before is unchanged and only the anonymous door sends it.

alter table public.place_creation_payments
  add column if not exists anonymous boolean not null default false;

alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_anonymous_check;
alter table public.place_creation_payments
  add constraint place_creation_payments_anonymous_check
    check (not anonymous or consumer_id is null);

comment on column public.place_creation_payments.anonymous is
  'MESITA-6630: true only for a row the guest web''s anonymous Add a place opened (consumer-place-create-anonymous-start); a deleted guest''s row (consumer_id SET NULL) stays false. consumer-place-create-anonymous-get serves only these rows.';

drop function if exists public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text);

create or replace function public.place_create_open(
  p_consumer_id uuid,
  p_google_place_id text,
  p_name text,
  p_amount_cents integer,
  p_livemode boolean,
  p_max_open integer default 3,
  p_plan_tier smallint default 0,
  p_place_amount_cents integer default null,
  p_plan_amount_cents integer default 0,
  p_partner_code text default null,
  p_list_amount_cents integer default null,
  p_discount_cents integer default 0,
  p_plan_mode text default 'pack',
  p_anonymous boolean default false
)
 returns jsonb
 language plpgsql
 security definer
set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_row public.place_creation_payments;
  v_tier smallint := coalesce(p_plan_tier, 0);
  v_plan_cents integer := coalesce(p_plan_amount_cents, 0);
  v_place_cents integer := p_place_amount_cents;
begin
  -- MESITA-6630: only the anonymous door marks a row, and it never names a guest.
  if coalesce(p_anonymous, false) and p_consumer_id is not null then
    raise exception 'place_create_open: an anonymous row names no guest' using errcode = '22023';
  end if;

  if v_place_cents is null and v_tier = 0 and v_plan_cents = 0 then
    v_place_cents := p_amount_cents;
  end if;

  -- MESITA-6205: two checkouts of one guest opened at once both counted the
  -- open ones before either inserted; the guest's lock makes the count and the
  -- insert one step.
  perform pg_advisory_xact_lock(hashtext('place_create_open:' || p_consumer_id::text));

  insert into public.place_creation_payments
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents,
     partner_code, list_amount_cents, discount_cents, plan_mode, anonymous)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents,
         p_partner_code, p_list_amount_cents, coalesce(p_discount_cents, 0), coalesce(p_plan_mode, 'pack'),
         coalesce(p_anonymous, false)
   where (select count(*) from public.place_creation_payments
           where consumer_id = p_consumer_id and status = 'open') < p_max_open
  on conflict (consumer_id, google_place_id) where status = 'open' do nothing
  returning * into v_row;
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'inserted', 'row', to_jsonb(v_row));
  end if;

  select * into v_row from public.place_creation_payments
   where consumer_id = p_consumer_id and google_place_id = p_google_place_id and status = 'open';
  if v_row.id is not null then
    return jsonb_build_object('outcome', 'reused', 'row', to_jsonb(v_row));
  end if;
  return jsonb_build_object('outcome', 'too_many');
end;
$function$;

comment on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean) is
  'MESITA-5180/5681/5752/6466/6630: opens a place_creation_payments row (≤ p_max_open open per guest, one open per guest and place) or returns the open one; p_plan_mode subscription marks a plan sold as a yearly Stripe subscription; p_anonymous marks a row the anonymous Add a place opened (no guest).';

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean) to service_role;
