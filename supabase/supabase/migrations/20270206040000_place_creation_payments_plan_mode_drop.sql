-- MESITA-7339 — the add-a-place subscription mode's last columns. MESITA-7312
-- removed the mode; MESITA-7317's schema drop missed these. Live: every row is
-- plan_mode 'pack' and stripe_subscription_id is null; the Edge Function never
-- sends p_plan_mode.
--
-- 1. place_create_open loses p_plan_mode and stops writing the column. Body
--    copied from 20270130124500_place_create_anonymous_marker.sql (the live
--    function); only the parameter and the insert's plan_mode change.
-- 2. The two CHECKs, the partial unique index and the two columns drop.
--
-- Rollback: re-add plan_mode text not null default 'pack' and
-- stripe_subscription_id text, the CHECKs and index from 20270125140000 /
-- MESITA-6466, and place_create_open from 20270130124500.

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- contract-drop-ok: unused the Edge Function never sends p_plan_mode (MESITA-7339)
drop function if exists public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, text, boolean);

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
     partner_code, list_amount_cents, discount_cents, anonymous)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents,
         p_partner_code, p_list_amount_cents, coalesce(p_discount_cents, 0),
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

comment on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, boolean) is
  'MESITA-5180/5681/5752/6630/7339: opens a place_creation_payments row (≤ p_max_open open per guest, one open per guest and place) or returns the open one; p_anonymous marks a row the anonymous Add a place opened (no guest).';

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer, boolean) to service_role;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
alter table public.place_creation_payments drop constraint if exists place_creation_payments_subscription_plan_check;
alter table public.place_creation_payments drop constraint if exists place_creation_payments_plan_mode_check;
drop index if exists public.place_creation_payments_subscription_key;
-- contract-drop-ok: unused every row is pack; nothing reads it (MESITA-7339)
alter table public.place_creation_payments drop column if exists plan_mode;
-- contract-drop-ok: unused never set since MESITA-7312; nothing reads it (MESITA-7339)
alter table public.place_creation_payments drop column if exists stripe_subscription_id;
