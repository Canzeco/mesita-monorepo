-- MESITA-5681 — a place-creation payment can record a Premier plan bought
-- with it (Pato, 2026-12-04, Genesis H1: the add-a-place checkout sells the
-- place only, the place with one year of Premier Pro, or the place with one
-- year of Premier Max; "One payment creates the place and starts the chosen
-- plan").
--
--   plan_tier            0 no plan · 1 Premier Pro · 2 Premier Max (the ranks
--                        premier_tier_rank answers)
--   place_amount_cents   the part of amount_cents that pays for the place;
--                        null on rows opened before this migration
--   plan_amount_cents    the part that pays for the plan's year; 0 with no plan
--   amount_cents         stays the total charged, in the row's currency
--
-- Additive: every existing row reads plan_tier 0 and plan_amount_cents 0 from
-- the column defaults (no table rewrite, no UPDATE). Nothing reads the new
-- columns yet; the checkout that sells the three products is MESITA-5712.
-- Safe to run twice.

-- ── The three columns ────────────────────────────────────────────────────
alter table public.place_creation_payments
  add column if not exists plan_tier smallint not null default 0,
  add column if not exists place_amount_cents integer,
  add column if not exists plan_amount_cents integer not null default 0;

comment on column public.place_creation_payments.plan_tier is
  'MESITA-5681: the Premier plan bought in the same payment: 0 none, 1 Pro, 2 Max (one year).';
comment on column public.place_creation_payments.place_amount_cents is
  'MESITA-5681: the part of amount_cents that pays for the place. Null on rows opened before the split existed; those are place only.';
comment on column public.place_creation_payments.plan_amount_cents is
  'MESITA-5681: the part of amount_cents that pays for the plan''s year; 0 when plan_tier is 0.';

-- ── What the parts must satisfy ──────────────────────────────────────────
alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_plan_tier_check,
  drop constraint if exists place_creation_payments_place_amount_cents_check,
  drop constraint if exists place_creation_payments_plan_amount_cents_check,
  drop constraint if exists place_creation_payments_parts_sum_check,
  drop constraint if exists place_creation_payments_plan_parts_check;

alter table public.place_creation_payments
  add constraint place_creation_payments_plan_tier_check
    check (plan_tier in (0, 1, 2)),
  -- The place's own price keeps the bounds amount_cents had when the place
  -- was the only product.
  add constraint place_creation_payments_place_amount_cents_check
    check (place_amount_cents is null or place_amount_cents between 50 and 10000),
  add constraint place_creation_payments_plan_amount_cents_check
    check (plan_amount_cents >= 0),
  -- The money rule: the two parts are the total, to the cent.
  add constraint place_creation_payments_parts_sum_check
    check (place_amount_cents is null or amount_cents = place_amount_cents + plan_amount_cents),
  -- No plan carries no plan money; a plan always carries the split and a
  -- price of its own.
  add constraint place_creation_payments_plan_parts_check
    check (
      (plan_tier = 0 and plan_amount_cents = 0)
      or (plan_tier > 0 and plan_amount_cents > 0 and place_amount_cents is not null)
    );

-- The total could not exceed US$100 while the place was the only product. A
-- year of Premier Max is US$999 today, so the total's ceiling moves to
-- US$2,000; the place's part keeps the old one (above).
alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_amount_cents_check;
alter table public.place_creation_payments
  add constraint place_creation_payments_amount_cents_check
    check (amount_cents between 50 and 200000);

-- ── The conditional insert, with the plan ────────────────────────────────
-- One function, no overload: the six-argument one goes and this one takes
-- its place, so PostgREST has one candidate. The three new arguments have
-- defaults, so the caller deployed today (six named arguments) keeps
-- opening place-only rows. Answers { outcome: "inserted" | "reused" |
-- "too_many", row } as before; a reused row keeps its own plan and amounts.
--
-- Called without the split, a place-only row stores the total as the place's
-- part. A tier with no split, or parts that do not add up, is refused by the
-- table's CHECKs (23514).
drop function if exists public.place_create_open(uuid, text, text, integer, boolean, integer);

create or replace function public.place_create_open(
  p_consumer_id uuid,
  p_google_place_id text,
  p_name text,
  p_amount_cents integer,
  p_livemode boolean,
  p_max_open integer default 3,
  p_plan_tier smallint default 0,
  p_place_amount_cents integer default null,
  p_plan_amount_cents integer default 0
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_row public.place_creation_payments;
  v_tier smallint := coalesce(p_plan_tier, 0);
  v_plan_cents integer := coalesce(p_plan_amount_cents, 0);
  v_place_cents integer := p_place_amount_cents;
begin
  if v_place_cents is null and v_tier = 0 and v_plan_cents = 0 then
    v_place_cents := p_amount_cents;
  end if;

  insert into public.place_creation_payments
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents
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

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer) to service_role;

comment on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer) is
  'MESITA-5180, MESITA-5681: opens one place_creation_payments row (one open per guest and place, at most p_max_open open per guest), with the Premier plan bought with it and the two amounts. Answers { outcome, row }. Service role only.';
