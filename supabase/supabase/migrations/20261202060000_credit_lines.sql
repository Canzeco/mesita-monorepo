-- MESITA-5409 — Credit lines.
--
-- A place's Credits Limit stops being a hardcoded tier (MX$0 / 10k / 50k,
-- MESITA-4732) or an admin override (places.credit_limit_cents, MESITA-3947)
-- and becomes the sum of its signed credit lines (Pato, 2026-12-01):
--
--   * A line is requested in USD from a fixed catalog (US$1,000 · 10,000 ·
--     100,000) once the place's Stripe account charges in that mode, and is
--     converted to the place's currency at the ECB rate of the day. The rate,
--     its date and source and the local amount are frozen on the row at
--     signing; later rates never touch it. Sending the request signs it.
--   * Mesita approves or rejects it (Admin › Manage › Credit lines). Approve
--     is live at once. An approved line can be ended with a note.
--   * Limit = Σ local_cents of approved, not-ended lines in that livemode and
--     in the place's currency.
--   * Lines fill strictly oldest first (signed_at, then id), computed, never
--     stored: used_i = clamp(outstanding − Σ earlier, 0, local_i).
--   * Each line snapshots Mesita's voucher fee range and fee. One fee per
--     place: the Admin fee (cashback_defaults.voucher_fee_bps) clamped to the
--     range of the place's newest SIGNED approved, not-ended line. Legacy and
--     manual lines never set it; with only legacy lines it is 500.
--
-- Every (place, livemode) whose limit is > 0 today, its override included,
-- gets one approved legacy line equal to it, so no sale stops at merge; the
-- seed RAISEs on the first pair whose limit moved.

-- ━━━ 1. The signed texts ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.credit_terms (
  version    text primary key check (version ~ '^[a-z0-9-]{1,64}$'),
  text       text not null check (length(text) > 0),
  sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  check (sha256 = encode(sha256(convert_to(text, 'UTF8')), 'hex'))
);
alter table public.credit_terms enable row level security;
revoke all on table public.credit_terms from public, anon, authenticated;
grant all on table public.credit_terms to service_role;
comment on table public.credit_terms is
  'MESITA-5409: the credit line terms by version. A line''s terms_version/text_sha256 point here; a new text is a new version (a migration), old lines keep theirs. sha256 is checked against text. RLS on, no policy: Edge Functions only.';

insert into public.credit_terms (version, text, sha256)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex')
  from (values
    ('credit-2026-12', $terms$Mesita credit line terms (version credit-2026-12)

1. What a credit line is. A credit line is the most prepaid credit (the price guests pay for vouchers plus the bonus Mesita shows them) that your place may owe its guests at once through Mesita. The line is stated in US dollars and converted to your place's currency at the European Central Bank (ECB) rate shown when you sign. That local amount is fixed for the life of the line. Later exchange rates never change it. More credit means a new line at the rate of that day.

2. Signing. Sending a credit line request signs these terms for your place. Mesita may approve or reject it. If Mesita approves it, the line counts toward your limit at once. Until then you may withdraw it.

3. Your guests' credit is your obligation. Every credit a guest buys at your place is owed by your place. You honour it for in-person visits at your place, at its full value, and it never expires. Ending or lowering a line never cancels credit already sold.

4. How lines fill. Your lines fill oldest first. Credit your guests redeem frees your newest line first. When the credit your guests hold reaches the total of your lines, new sales pause until guests redeem or a new line is approved.

5. Mesita's fee. Mesita charges a fee on each voucher's price, never on the bonus, within the range stated on your line. Mesita may change the fee inside that range with 30 days' notice. A fee outside it needs a new line.

6. Payments, refunds and disputes. Guests pay through your connected Stripe account. Refunds and card disputes are carried by that account.

7. Ending a line. Mesita may end a line, with a note saying why. It stops counting toward your limit at once. Credit already sold stays owed and honoured.

8. These terms add to Mesita's terms for businesses. Where they differ about credit lines, these terms win.$terms$),
    ('legacy-2026-12', 'Credit carried over from the limit in force on 1 Dec 2026, before credit lines existed. It keeps that limit until Mesita ends it; Mesita''s voucher fee on it stays at 5% until the place signs a credit line.')
  ) as v(version, text)
on conflict (version) do nothing;

-- ━━━ 2. Exchange rates ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.fx_daily_rates (
  rate_date  date not null,
  base       text not null default 'USD' check (base = 'USD'),
  quote      text not null check (quote ~ '^[A-Z]{3}$'),
  rate       numeric(18, 8) not null check (rate > 0),
  source     text not null check (source in ('ecb')),
  fetched_at timestamptz not null default now(),
  primary key (rate_date, quote)
);
alter table public.fx_daily_rates enable row level security;
revoke all on table public.fx_daily_rates from public, anon, authenticated;
grant all on table public.fx_daily_rates to service_role;
comment on table public.fx_daily_rates is
  'MESITA-5409: USD→quote rates by ECB date, fetched from Frankfurter by _shared/fx.ts (on conflict do nothing) and never edited. A credit line freezes the rate it was signed at on its own row. RLS on, no policy: Edge Functions only.';

insert into public.admin_reset_preserve (table_name, reason) values
  ('credit_terms', 'MESITA-5409: the signed credit line texts are legal record, not operational data.'),
  ('fx_daily_rates', 'MESITA-5409: published exchange rates are reference data.')
on conflict (table_name) do nothing;

-- ━━━ 3. The fee range (Admin › Offers) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

alter table public.cashback_defaults
  add column if not exists voucher_fee_min_bps integer not null default 200,
  add column if not exists voucher_fee_max_bps integer not null default 1000,
  add column if not exists voucher_fee_bps     integer not null default 500;
alter table public.cashback_defaults drop constraint if exists cashback_defaults_voucher_fee_chk;
alter table public.cashback_defaults add constraint cashback_defaults_voucher_fee_chk check (
  0 <= voucher_fee_min_bps and voucher_fee_min_bps <= voucher_fee_bps
  and voucher_fee_bps <= voucher_fee_max_bps and voucher_fee_max_bps <= 2000);
comment on column public.cashback_defaults.voucher_fee_bps is
  'MESITA-5409: Mesita''s voucher fee today, basis points of each voucher''s price (never the bonus). A place pays it clamped to the range of its newest signed credit line (place_credit_limit_info.fee_bps). Admin › Offers.';
comment on column public.cashback_defaults.voucher_fee_min_bps is
  'MESITA-5409: the lowest fee a new credit line discloses. 0 ≤ min ≤ current ≤ max ≤ 2000.';
comment on column public.cashback_defaults.voucher_fee_max_bps is
  'MESITA-5409: the highest fee a new credit line discloses. 0 ≤ min ≤ current ≤ max ≤ 2000.';

-- ━━━ 4. The lines ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create table if not exists public.place_credit_lines (
  id            uuid primary key default gen_random_uuid(),
  place_id      uuid not null references public.places(id) on delete cascade,
  livemode      boolean not null,
  request_id    uuid not null,
  usd_cents     bigint,
  currency      text not null check (currency ~ '^[A-Z]{3}$'),
  fx_rate       numeric(18, 8),
  fx_date       date,
  fx_source     text not null check (fx_source in ('ecb', 'identity', 'legacy', 'manual')),
  local_cents   bigint not null check (local_cents > 0),
  fee_min_bps   integer not null,
  fee_max_bps   integer not null,
  fee_bps       integer not null,
  terms_version text not null references public.credit_terms(version),
  text_sha256   text not null check (text_sha256 ~ '^[0-9a-f]{64}$'),
  status        text not null check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  -- No foreign keys on the people: the record outlives the account.
  signed_by     uuid,
  signed_by_email text,
  signed_at     timestamptz not null default now(),
  decided_by    uuid,
  decided_at    timestamptz,
  decision_note text check (decision_note is null or length(decision_note) between 1 and 500),
  ended_at      timestamptz,
  ended_by      uuid,
  end_note      text check (end_note is null or length(end_note) between 1 and 500),
  created_at    timestamptz not null default now(),
  unique (place_id, request_id),
  -- A requested line is a catalog amount at an ECB (or USD identity) rate;
  -- a legacy or manual line has no US$ and no rate.
  check (
    (fx_source in ('ecb', 'identity') and usd_cents in (100000, 1000000, 10000000)
       and fx_rate is not null and fx_date is not null)
    or (fx_source in ('legacy', 'manual') and usd_cents is null and fx_rate is null and fx_date is null)),
  check (fx_source <> 'identity' or (currency = 'USD' and fx_rate = 1)),
  check (0 <= fee_min_bps and fee_min_bps <= fee_bps and fee_bps <= fee_max_bps and fee_max_bps <= 2000),
  check ((status = 'pending') = (decided_at is null)),
  check (ended_at is null or status = 'approved'),
  check ((ended_at is null) = (end_note is null))
);
create unique index if not exists place_credit_lines_one_pending
  on public.place_credit_lines (place_id, livemode) where status = 'pending';
create index if not exists place_credit_lines_place_idx
  on public.place_credit_lines (place_id, livemode, signed_at, id);
alter table public.place_credit_lines enable row level security;
revoke all on table public.place_credit_lines from public, anon, authenticated;
grant all on table public.place_credit_lines to service_role;
comment on table public.place_credit_lines is
  'MESITA-5409: a place''s credit lines. The frozen terms (usd_cents, currency, fx_rate, fx_date, fx_source, local_cents, fee range, terms_version, text_sha256, signer) never change after insert; status moves pending → approved | rejected | withdrawn, and an approved line may be ended once. Limit = Σ local_cents of approved, not-ended lines in the livemode and the place''s currency (place_credit_limit_info). One pending per place and livemode. RLS on, no policy: Edge Functions only.';

-- The frozen terms and the state machine, whoever writes.
create or replace function public.place_credit_lines_guard()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  if (new.place_id, new.livemode, new.request_id, new.usd_cents, new.currency, new.fx_rate, new.fx_date,
      new.fx_source, new.local_cents, new.fee_min_bps, new.fee_max_bps, new.fee_bps, new.terms_version,
      new.text_sha256, new.signed_by, new.signed_by_email, new.signed_at)
     is distinct from
     (old.place_id, old.livemode, old.request_id, old.usd_cents, old.currency, old.fx_rate, old.fx_date,
      old.fx_source, old.local_cents, old.fee_min_bps, old.fee_max_bps, old.fee_bps, old.terms_version,
      old.text_sha256, old.signed_by, old.signed_by_email, old.signed_at) then
    raise exception 'a credit line''s signed terms never change' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and old.status <> 'pending' then
    raise exception 'a credit line leaves pending once (% → %)', old.status, new.status using errcode = '23514';
  end if;
  if old.ended_at is not null and new.ended_at is distinct from old.ended_at then
    raise exception 'an ended credit line stays ended' using errcode = '23514';
  end if;
  return new;
end;
$function$;
revoke all on function public.place_credit_lines_guard() from public, anon, authenticated;
drop trigger if exists place_credit_lines_guard on public.place_credit_lines;
create trigger place_credit_lines_guard
  before update on public.place_credit_lines
  for each row execute function public.place_credit_lines_guard();

-- ━━━ 5. Snapshot today's limit, before it changes ━━━━━━━━━━━━━━━━━━━━━━━━━━

create temp table credit_lines_seed on commit drop as
  select p.id as place_id, lm.livemode, upper(p.currency) as currency,
         coalesce((public.place_credit_limit_info(p.id, lm.livemode) ->> 'limit_cents')::bigint, 0) as limit_cents
    from public.places p
    cross join (values (true), (false)) as lm(livemode);

-- ━━━ 6. The limit, the fee and the chain ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

-- Lines that count: approved, not ended, this livemode, the place's currency.
create or replace function public.place_credit_lines_live(p_place_id uuid, p_livemode boolean)
 returns setof public.place_credit_lines
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select l.*
    from public.place_credit_lines l
    join public.places p on p.id = l.place_id
   where l.place_id = p_place_id
     and l.livemode = p_livemode
     and l.status = 'approved'
     and l.ended_at is null
     and l.currency = upper(p.currency)
   order by l.signed_at, l.id;
$function$;
revoke all on function public.place_credit_lines_live(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_credit_lines_live(uuid, boolean) to service_role;
comment on function public.place_credit_lines_live(uuid, boolean) is
  'MESITA-5409: the lines that make a place''s limit in one livemode, oldest first (signed_at, id): approved, not ended, in the place''s currency. Service role only.';

-- Same signature as before, so business-web-get-payments, vouchers.ts,
-- place_credit_room_batch and admin_credit_limits keep working. tier is
-- credit_lines; next is null; fee_bps is new.
create or replace function public.place_credit_limit_info(p_place_id uuid, p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with place as (
    select p.id, upper(p.currency) as currency from public.places p where p.id = p_place_id
  ),
  live as (
    select * from public.place_credit_lines_live(p_place_id, p_livemode)
  ),
  fee_line as (
    -- The newest signed line; with none, the newest legacy line (500/500).
    select l.id, l.fee_min_bps, l.fee_max_bps
      from live l
     where l.fx_source <> 'manual'
     order by (l.fx_source = 'legacy'), l.signed_at desc, l.id desc
     limit 1
  ),
  defaults as (
    select coalesce((select d.voucher_fee_bps from public.cashback_defaults d where d.id), 500) as fee_bps
  )
  select jsonb_build_object(
    'limit_cents', coalesce((select sum(l.local_cents) from live l), 0)::bigint,
    'currency', pl.currency,
    'tier', 'credit_lines',
    'next', null,
    'fee_bps', case
                 when fl.id is null then d.fee_bps
                 else least(greatest(d.fee_bps, fl.fee_min_bps), fl.fee_max_bps)
               end,
    'fee_line_id', fl.id)
    from place pl
    cross join defaults d
    left join fee_line fl on true;
$function$;
revoke all on function public.place_credit_limit_info(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_credit_limit_info(uuid, boolean) to service_role;
comment on function public.place_credit_limit_info(uuid, boolean) is
  'MESITA-5409: a place''s Credits Limit in one livemode: { limit_cents (Σ local_cents of place_credit_lines_live), currency, tier credit_lines, next null, fee_bps, fee_line_id }. fee_bps = cashback_defaults.voucher_fee_bps clamped to the newest signed live line''s range (legacy lines: 500/500; manual lines never count); no line: the Admin fee. null when the place does not exist. A null livemode counts nothing. Service role only.';

create or replace function public.place_credit_limit(p_place_id uuid, p_livemode boolean)
 returns bigint
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select (public.place_credit_limit_info(p_place_id, p_livemode) ->> 'limit_cents')::bigint;
$function$;
revoke all on function public.place_credit_limit(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_credit_limit(uuid, boolean) to service_role;
comment on function public.place_credit_limit(uuid, boolean) is
  'MESITA-5409: the place''s Credits Limit in cents in one livemode (place_credit_limit_info''s limit_cents), null when no such place. Service role only.';

-- One release's bridge for Edge Functions deployed before this migration
-- (they call the one-argument form): the larger of the two universes, as the
-- old tier with a null livemode counted a Stripe account in either. The buy
-- itself re-reads the limit in its own livemode (wallet_open_purchase).
create or replace function public.place_credit_limit(p_place_id uuid)
 returns bigint
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  select greatest(public.place_credit_limit(p_place_id, true), public.place_credit_limit(p_place_id, false));
$function$;
revoke all on function public.place_credit_limit(uuid) from public, anon, authenticated;
grant execute on function public.place_credit_limit(uuid) to service_role;
comment on function public.place_credit_limit(uuid) is
  'MESITA-5409 bridge: the larger of place_credit_limit(place, true/false), for Edge Functions deployed before credit lines. Nothing in the repo calls it; drop it in a later migration.';

-- The chain: each live line with what it holds, oldest first.
create or replace function public.place_credit_line_chain(p_place_id uuid, p_livemode boolean)
 returns table (line_id uuid, seq integer, local_cents bigint, used_cents bigint, remaining_cents bigint)
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with live as (
    select l.id, l.local_cents,
           row_number() over (order by l.signed_at, l.id)::integer as seq,
           coalesce(sum(l.local_cents) over (order by l.signed_at, l.id
                                             rows between unbounded preceding and 1 preceding), 0)::bigint as before_cents
      from public.place_credit_lines_live(p_place_id, p_livemode) l
  ),
  owed as (
    select greatest(public.wallet_place_outstanding(p_place_id, lower(p.currency), p_livemode)::bigint, 0) as cents
      from public.places p where p.id = p_place_id
  )
  select v.id, v.seq, v.local_cents,
         least(greatest(o.cents - v.before_cents, 0), v.local_cents) as used_cents,
         v.local_cents - least(greatest(o.cents - v.before_cents, 0), v.local_cents) as remaining_cents
    from live v cross join owed o
   order by v.seq;
$function$;
revoke all on function public.place_credit_line_chain(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_credit_line_chain(uuid, boolean) to service_role;
comment on function public.place_credit_line_chain(uuid, boolean) is
  'MESITA-5409: the live lines oldest first with used_cents = clamp(outstanding − Σ earlier, 0, local_cents): the oldest fills first, redemption empties the newest first. Computed, never stored. Service role only.';

-- ━━━ 7. The buy reads the limit itself, under the lock ━━━━━━━━━━━━━━━━━━━━━

create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_credit bigint;
  v_outstanding bigint;
  v_limit bigint;
  v_lead uuid;
  v_stage text := 'lead';
  r jsonb;
begin
  -- One buy at a time per place: the check and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
  -- a limit before an End cannot pass after it. The caller's value is a
  -- hint that can only lower it.
  v_limit := public.place_credit_limit(v_place, v_livemode);
  if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);
  if v_limit is null or v_outstanding + v_credit > v_limit then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin')
    returning id into v_lead;
    v_stage := 'follower';
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin');
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. On the lead it is
    -- the request_id (or Welcome's once index): the caller resumes; on a
    -- follower, Welcome bought meanwhile.
    return jsonb_build_object('ok', false, 'code', case when v_stage = 'lead' then 'duplicate' else 'welcome_used' end);
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
revoke all on function public.wallet_open_purchase(jsonb, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.wallet_open_purchase(jsonb, jsonb, bigint) to service_role;
comment on function public.wallet_open_purchase(jsonb, jsonb, bigint) is
  'MESITA-5134/5145/5409: a voucher buy''s rows (the lead under its request_id, then a basket''s followers pointing to it, all with the lead''s origin), all in status opening, written only if the place''s outstanding credit (wallet_place_outstanding, money in flight included) plus this basket''s price and bonus stays within the place''s credit-line limit in the lead''s livemode, read inside a per-place advisory lock (p_limit_cents, when given, can only lower it). Answers { ok, purchase_id } or { ok: false, code: place_cap | duplicate | welcome_used }. Called by _shared/vouchers.ts openPurchaseRow. Service role only.';

-- ━━━ 8. The currency locks once a line is approved ━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.place_currency_open(p_place_id uuid)
returns boolean
language sql
stable security definer
set search_path to 'public'
as $function$
  select not exists (select 1 from public.loyalty_cards_contracts where place_id = p_place_id and ended_at is null)
     and not exists (select 1 from public.place_payment_accounts where place_id = p_place_id)
     and not exists (select 1 from public.wallet_entries where place_id = p_place_id)
     and not exists (select 1 from public.wallet_payments where place_id = p_place_id)
     and not exists (select 1 from public.wallet_purchases where place_id = p_place_id)
     and not exists (select 1 from public.pay_tabs where place_id = p_place_id)
     and not exists (select 1 from public.place_credit_lines where place_id = p_place_id and status = 'approved')
$function$;
revoke execute on function public.place_currency_open(uuid) from public, anon, authenticated;

-- ━━━ 9. Decide, end, grant (Admin) ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

create or replace function public.admin_decide_credit_line(
  p_line_id uuid, p_action text, p_note text, p_admin uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_charging boolean;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_before bigint;
  v_after bigint;
begin
  if p_action not in ('approve', 'reject', 'end') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_line from public.place_credit_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_before := public.place_credit_limit(v_line.place_id, v_line.livemode);

  if p_action in ('approve', 'reject') then
    if v_line.status <> 'pending' then
      return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_line.status);
    end if;
    if p_action = 'approve' then
      select upper(currency) into v_place_currency from public.places where id = v_line.place_id;
      if v_place_currency is distinct from v_line.currency then
        return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                  'line_currency', v_line.currency, 'place_currency', v_place_currency);
      end if;
      select exists (select 1 from public.place_payment_accounts a
                      where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode)
        into v_charging;
      if not v_charging then
        return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
      end if;
    end if;
    update public.place_credit_lines
       set status = case p_action when 'approve' then 'approved' else 'rejected' end,
           decided_by = p_admin, decided_at = now(), decision_note = v_note
     where id = p_line_id;
  else
    if v_line.status <> 'approved' or v_line.ended_at is not null then
      return jsonb_build_object('ok', false, 'code', 'not_approved',
                                'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
    end if;
    if v_note is null then
      return jsonb_build_object('ok', false, 'code', 'note_required');
    end if;
    update public.place_credit_lines
       set ended_at = now(), ended_by = p_admin, end_note = v_note
     where id = p_line_id;
  end if;
  v_after := public.place_credit_limit(v_line.place_id, v_line.livemode);
  return jsonb_build_object('ok', true, 'line_id', p_line_id, 'place_id', v_line.place_id,
                            'limit_before_cents', v_before, 'limit_after_cents', v_after);
end;
$function$;
revoke all on function public.admin_decide_credit_line(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_decide_credit_line(uuid, text, text, uuid) to service_role;
comment on function public.admin_decide_credit_line(uuid, text, text, uuid) is
  'MESITA-5409 (operator): approve or reject a pending line, or end an approved one, under the row lock. Approve re-checks that the place''s Stripe account charges in the line''s livemode and that the place''s currency is the line''s, and is live at once. End needs a note. Answers { ok, limit_before_cents, limit_after_cents } or { ok: false, code: bad_request | not_found | not_pending | not_approved | currency_mismatch | stripe_not_charging | note_required }. Called by admin-web-decide-credit-line. Service role only.';

create or replace function public.admin_grant_credit_line(
  p_place_id uuid, p_livemode boolean, p_local_cents bigint, p_note text, p_admin uuid, p_admin_email text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_fee record;
  v_id uuid;
  v_before bigint;
begin
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if p_local_cents is null or p_local_cents <= 0 or p_local_cents > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select upper(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  v_before := public.place_credit_limit(p_place_id, p_livemode);
  -- A grant never moves the fee: it copies the newest signed line's terms.
  select l.fee_min_bps, l.fee_max_bps, l.fee_bps into v_fee
    from public.place_credit_lines_live(p_place_id, p_livemode) l
   where l.fx_source in ('ecb', 'identity')
   order by l.signed_at desc, l.id desc
   limit 1;
  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email,
                                         signed_at, decided_by, decided_at, decision_note)
  values (p_place_id, p_livemode, gen_random_uuid(), null, v_currency, null, null,
          'manual', p_local_cents, coalesce(v_fee.fee_min_bps, 500), coalesce(v_fee.fee_max_bps, 500),
          coalesce(v_fee.fee_bps, 500),
          'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'),
          'approved', p_admin, p_admin_email, now(), p_admin, now(), v_note)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'line_id', v_id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', public.place_credit_limit(p_place_id, p_livemode));
end;
$function$;
revoke all on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) to service_role;
comment on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text) is
  'MESITA-5409 (operator): Grant credit line, the escape hatch: an approved manual line of any amount in the place''s currency (fx_source manual, no US$, note required). It copies the fee terms of the newest signed line (500/500/500 with none) and never sets the place''s fee. Called by admin-web-grant-credit-line. Service role only.';

-- The Admin page in one read: every line in a livemode with its place's
-- risk signals, one query (no per-row calls).
create or replace function public.admin_credit_lines(p_livemode boolean)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to 'public'
as $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode
  ),
  facts as (
    select p.id, upper(p.currency) as currency, p.created_at,
           coalesce(nullif(pp.name, ''), pp.google_name) as name,
           exists (select 1 from public.place_payment_accounts a
                    where a.place_id = p.id and a.charges_enabled and a.livemode = p_livemode) as stripe_charging,
           public.place_credit_limit(p.id, p_livemode) as limit_cents,
           greatest(public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint, 0) as outstanding_cents
      from public.places p
      left join public.place_profiles pp on pp.id = p.id
     where p.id in (select place_id from lines)
  ),
  sales as (
    select w.place_id,
           coalesce(sum(w.amount_cents) filter (where w.paid_at >= now() - interval '30 days'
                                                and w.status in ('paid', 'partly_refunded', 'needs_review')), 0)::bigint as sales_30d_cents,
           count(*) filter (where w.status in ('refunded', 'partly_refunded') and w.paid_at >= now() - interval '90 days')::integer as refunds_90d,
           count(*) filter (where w.dispute_status is not null and w.disputed_at >= now() - interval '90 days')::integer as disputes_90d
      from public.wallet_purchases w
     where w.livemode = p_livemode and w.place_id in (select id from facts)
     group by w.place_id
  )
  select jsonb_build_object(
    'lines', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'place_id', l.place_id, 'place_name', pl.name,
        'usd_cents', l.usd_cents, 'currency', l.currency, 'local_cents', l.local_cents,
        'fx_rate', l.fx_rate, 'fx_date', l.fx_date, 'fx_source', l.fx_source,
        'fee_min_bps', l.fee_min_bps, 'fee_max_bps', l.fee_max_bps, 'fee_bps', l.fee_bps,
        'terms_version', l.terms_version, 'status', l.status,
        'signed_at', l.signed_at, 'signed_by_email', l.signed_by_email,
        'decided_at', l.decided_at, 'decision_note', l.decision_note,
        'ended_at', l.ended_at, 'end_note', l.end_note,
        'place_currency', pl.currency, 'stripe_charging', pl.stripe_charging,
        'limit_cents', pl.limit_cents, 'outstanding_cents', pl.outstanding_cents,
        'place_created_at', pl.created_at,
        'sales_30d_cents', coalesce(s.sales_30d_cents, 0),
        'refunds_90d', coalesce(s.refunds_90d, 0),
        'disputes_90d', coalesce(s.disputes_90d, 0))
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      left join sales s on s.place_id = l.place_id), '[]'::jsonb));
$function$;
revoke all on function public.admin_credit_lines(boolean) from public, anon, authenticated;
grant execute on function public.admin_credit_lines(boolean) to service_role;
comment on function public.admin_credit_lines(boolean) is
  'MESITA-5409 (operator): every credit line in one livemode, pending first, each with its place''s risk signals (account age = places.created_at, Stripe charging, current limit, outstanding, 30-day voucher sales, 90-day refunds and disputes), in one query. Read by admin-web-list-credit-lines. Service role only.';

-- ━━━ 10. Retire the override's writer ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

revoke all on function public.admin_set_place_credit_limit(uuid, bigint) from public, anon, authenticated, service_role;
comment on column public.places.credit_limit_cents is
  'MESITA-3947, history since MESITA-5409: an admin''s own limit for the place. It no longer feeds the limit: it was carried over into a legacy credit line on 2 Dec 2026, and its writer is revoked.';

-- ━━━ 11. Carry over today's limits ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

do $seed$
declare
  v_sha text := (select sha256 from public.credit_terms where version = 'legacy-2026-12');
  v_expected integer;
  v_inserted integer;
  r record;
begin
  select count(*) into v_expected from credit_lines_seed where limit_cents > 0;

  insert into public.place_credit_lines (place_id, livemode, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email,
                                         signed_at, decided_by, decided_at)
  select s.place_id, s.livemode, gen_random_uuid(), null, s.currency, null, null,
         'legacy', s.limit_cents, 500, 500, 500,
         'legacy-2026-12', v_sha, 'approved', c.signed_by, c.signed_by_email,
         least(coalesce(c.signed_at, p.created_at, now()), now()), null, now()
    from credit_lines_seed s
    join public.places p on p.id = s.place_id
    left join lateral (
      select k.signed_by, k.signed_by_email, k.signed_at
        from public.loyalty_cards_contracts k
       where k.place_id = s.place_id and k.ended_at is null
       order by k.signed_at desc
       limit 1
    ) c on true
   where s.limit_cents > 0;
  get diagnostics v_inserted = row_count;

  if v_inserted <> v_expected then
    raise exception 'credit lines seed: % pairs had a limit, % legacy lines inserted', v_expected, v_inserted;
  end if;

  for r in
    select s.place_id, s.livemode, s.limit_cents as old_cents,
           coalesce(public.place_credit_limit(s.place_id, s.livemode), 0) as new_cents
      from credit_lines_seed s
  loop
    if r.old_cents <> r.new_cents then
      raise exception 'credit lines seed: place % livemode % had limit % and now has %',
        r.place_id, r.livemode, r.old_cents, r.new_cents;
    end if;
  end loop;

  for r in
    select s.place_id, s.livemode, s.currency, s.limit_cents,
           coalesce(nullif(pp.name, ''), pp.google_name) as name
      from credit_lines_seed s
      left join public.place_profiles pp on pp.id = s.place_id
     where s.limit_cents > 0
     order by s.livemode desc, name
  loop
    raise notice 'credit lines seed: carried % (%) livemode=% % %', r.name, r.place_id, r.livemode, r.currency, r.limit_cents;
  end loop;
  for r in
    select s.place_id, s.livemode, s.currency, coalesce(nullif(pp.name, ''), pp.google_name) as name
      from credit_lines_seed s
      left join public.place_profiles pp on pp.id = s.place_id
     where s.limit_cents = 0
       and (exists (select 1 from public.place_payment_accounts a where a.place_id = s.place_id)
            or exists (select 1 from public.loyalty_cards_contracts k where k.place_id = s.place_id and k.ended_at is null))
     order by s.livemode desc, name
  loop
    raise notice 'credit lines seed: zero limit % (%) livemode=% %', r.name, r.place_id, r.livemode, r.currency;
  end loop;
  raise notice 'credit lines seed: % lines carried over; % place/livemode pairs left at zero',
    v_inserted, (select count(*) from credit_lines_seed where limit_cents = 0);
end
$seed$;
