-- MESITA-5752 — a valid partner code takes exactly 10% off what a place pays
-- Mesita, and the purchase remembers the code, the list price and the
-- discount (Pato, 2026-12-04, Genesis I1 and I2, point 20: "Stripe is
-- charged the already discounted amount").
--
-- Both purchase tables a place pays Mesita through gain three columns:
--
--   partner_code       the code as stored in partner_codes.code; null without one
--   list_amount_cents  the payment's price before the discount; null without a code
--   discount_cents     what the code took off; 0 without a code
--
-- amount_cents stays what Stripe charges. With a code, amount_cents =
-- list_amount_cents − discount_cents, to the cent. On place_creation_payments
-- the two parts (place_amount_cents, plan_amount_cents) are the discounted
-- parts Stripe's two lines carry, so they still add up to amount_cents; the
-- place's part may now sit under 50 cents (a discounted US$0.50 place inside
-- a plan purchase), the total keeps Stripe's minimum.
--
-- No foreign key to partner_codes: a purchase keeps the word it was paid with
-- whatever happens to the code later. The rounding rule (half up, 10%) lives
-- in the functions (_shared/partners/code.ts), not here.
--
-- Additive: every existing row reads partner_code null, list_amount_cents
-- null and discount_cents 0 from the defaults (no table rewrite, no UPDATE),
-- so every CHECK below holds for them. place_create_open gains three
-- arguments with defaults: the caller deployed today (nine named arguments)
-- keeps opening rows without a code. Safe to run twice.

-- ── place_creation_payments ──────────────────────────────────────────────
alter table public.place_creation_payments
  add column if not exists partner_code text,
  add column if not exists list_amount_cents integer,
  add column if not exists discount_cents integer not null default 0;

comment on column public.place_creation_payments.partner_code is
  'MESITA-5752: the partner code the payment used (partner_codes.code as stored), null without one.';
comment on column public.place_creation_payments.list_amount_cents is
  'MESITA-5752: the whole payment before the partner discount; null without a code. amount_cents = list_amount_cents - discount_cents.';
comment on column public.place_creation_payments.discount_cents is
  'MESITA-5752: what the partner code took off the whole payment (10%, rounded half up); 0 without a code.';

alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_partner_code_check,
  drop constraint if exists place_creation_payments_discount_check,
  drop constraint if exists place_creation_payments_place_amount_cents_check;

alter table public.place_creation_payments
  add constraint place_creation_payments_partner_code_check
    check (partner_code is null or partner_code ~ '^[A-Z0-9]{4,15}$'),
  -- The money rule: no code, no discount; a code, the list less the
  -- discount is the charge.
  add constraint place_creation_payments_discount_check
    check (
      (partner_code is null and list_amount_cents is null and discount_cents = 0)
      or (
        partner_code is not null
        and list_amount_cents is not null
        and discount_cents >= 0
        and discount_cents < list_amount_cents
        and amount_cents = list_amount_cents - discount_cents
      )
    ),
  -- A discounted place part may go under 50 cents; the ceiling stays.
  add constraint place_creation_payments_place_amount_cents_check
    check (place_amount_cents is null or place_amount_cents between 1 and 10000);

-- ── premier_refill_purchases ─────────────────────────────────────────────
alter table public.premier_refill_purchases
  add column if not exists partner_code text,
  add column if not exists list_amount_cents integer,
  add column if not exists discount_cents integer not null default 0;

comment on column public.premier_refill_purchases.partner_code is
  'MESITA-5752: the partner code the purchase used (partner_codes.code as stored), null without one.';
comment on column public.premier_refill_purchases.list_amount_cents is
  'MESITA-5752: the amount the server named (pack, upgrade difference or renewal) before the partner discount; null without a code.';
comment on column public.premier_refill_purchases.discount_cents is
  'MESITA-5752: what the partner code took off (10%, rounded half up); 0 without a code.';

alter table public.premier_refill_purchases
  drop constraint if exists premier_refill_purchases_partner_code_check,
  drop constraint if exists premier_refill_purchases_discount_check;

alter table public.premier_refill_purchases
  add constraint premier_refill_purchases_partner_code_check
    check (partner_code is null or partner_code ~ '^[A-Z0-9]{4,15}$'),
  add constraint premier_refill_purchases_discount_check
    check (
      (partner_code is null and list_amount_cents is null and discount_cents = 0)
      or (
        partner_code is not null
        and list_amount_cents is not null
        and discount_cents >= 0
        and discount_cents < list_amount_cents
        and amount_cents = list_amount_cents - discount_cents
      )
    );

-- ── The conditional insert, with the code ────────────────────────────────
-- One function, no overload: the nine-argument one goes and this one takes
-- its place, so PostgREST has one candidate. The three new arguments have
-- defaults, so a call without them opens a row exactly as before. A reused
-- row keeps its own plan, amounts and code; the caller closes it when the
-- code differs.
drop function if exists public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer);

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
  p_discount_cents integer default 0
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
    (consumer_id, google_place_id, name, amount_cents, livemode, plan_tier, place_amount_cents, plan_amount_cents,
     partner_code, list_amount_cents, discount_cents)
  select p_consumer_id, p_google_place_id, nullif(left(coalesce(p_name, ''), 300), ''), p_amount_cents, p_livemode,
         v_tier, v_place_cents, v_plan_cents,
         p_partner_code, p_list_amount_cents, coalesce(p_discount_cents, 0)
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

revoke all on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer) from public, anon, authenticated;
grant execute on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer) to service_role;

comment on function public.place_create_open(uuid, text, text, integer, boolean, integer, smallint, integer, integer, text, integer, integer) is
  'MESITA-5180, MESITA-5681, MESITA-5752: opens one place_creation_payments row (one open per guest and place, at most p_max_open open per guest), with the Premier plan bought with it, the two amounts and the partner code with its list amount and discount. Answers { outcome, row }. Service role only.';
