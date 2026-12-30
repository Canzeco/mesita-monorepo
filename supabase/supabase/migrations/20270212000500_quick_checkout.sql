-- MESITA-8110: Quick Checkout. A visitor with no account buys a voucher on
-- mesita.ai and takes it later through its link, mesita.ai/v/<key>.
--
-- One structure for every voucher purchase, wherever it is bought: one
-- wallet_purchases row that says who paid (paid_by), where it came from
-- (channel, source), its owner (consumer_id) and its state (status,
-- claimed_at). Bought in the app, the buyer owns it at once. Bought with Quick
-- Checkout, the owner is empty until someone takes it.
--
-- UNCLAIMED MEANS paid_by = 'quick_checkout' and claimed_at is null. Never test
-- consumer_id is null: a person who took a voucher and then closed their
-- account leaves it null too, and that voucher is never takeable again.
--
-- New
--   voucher_links                 one row per Quick purchase: its key and email
--   wallet_quick_open             opens the purchase and its link together
--   wallet_quick_settle           the one way a Quick purchase becomes paid
--   voucher_link_state            what the link is worth now
--   wallet_voucher_claim          gives the voucher to the person who takes it
--   voucher_link_email_replace    another address, and so another key
--   voucher_link_email_take/mark  the email queue
-- Patched in place (pg_get_functiondef, one exact match each)
--   wallet_credit_purchase        refuses a Quick row outside wallet_quick_settle
--   wallet_refund_purchase        a refund of unclaimed credit cancels it
--   internal.wallet_entries_append_only  the claim may name the owner of nameless credit
--   wallet_dispute_hold_close     remembers a dispute that closed before the claim
--   internal.commerce_refunds_guard  a claim may split the nameless refund of
--                                 an account whose place already paid
--
-- Lock order: purchase, link, wallet_lock(guest, place), place_capacity_lock,
-- commerce_accounts, commerce_refunds. wallet_quick_open takes the capacity
-- lock and then only inserts, so it waits for no purchase row while holding it.
--
-- Additive. Switches nothing on: the flag quick_checkout is off unless it is
-- stored as true, and app_config.web_places is not touched.
--
-- Rollback (while no Quick purchase exists): drop the seven functions and
-- voucher_links; reverse the five replaces; delete the two app_limits rows;
-- drop the three columns.

-- ── 1. The purchase ────────────────────────────────────────────────────────

alter table public.wallet_purchases
  add column if not exists paid_by text not null default 'customer',
  add column if not exists source text,
  add column if not exists claimed_at timestamptz;

alter table public.wallet_purchases
  add constraint wallet_purchases_paid_by_check check (paid_by in ('customer', 'quick_checkout')),
  add constraint wallet_purchases_source_check check (source is null or source in ('google', 'instagram', 'qr')),
  add constraint wallet_purchases_quick_shape_check check (
    case when paid_by = 'customer' then claimed_at is null
         else voucher is not null and voucher in ('voucher_200', 'voucher_1000')
              and basket_lead_id is null and special_advance_id is null and pay_source = 'card'
              and (consumer_id is null or claimed_at is not null)
              and (claimed_at is null or paid_at is not null)
    end);

create unique index if not exists wallet_purchases_quick_request_idx
  on public.wallet_purchases (request_id) where paid_by = 'quick_checkout';
create index if not exists wallet_purchases_quick_unpaid_idx
  on public.wallet_purchases (place_id, created_at)
  where paid_by = 'quick_checkout' and status in ('opening', 'open');

comment on column public.wallet_purchases.paid_by is
  'MESITA-8110: who paid. customer = a signed-in guest, the owner at once. quick_checkout = a visitor with no account; consumer_id stays null until someone takes the voucher through its link. Unclaimed is paid_by = quick_checkout and claimed_at is null, never consumer_id is null.';
comment on column public.wallet_purchases.source is
  'MESITA-8110: what brought the buyer: google, instagram, qr, or null when nothing says.';
comment on column public.wallet_purchases.claimed_at is
  'MESITA-8110: when someone took a Quick Checkout voucher. Null: not taken yet, or a customer purchase, which is never taken. Written once, by wallet_voucher_claim.';
comment on column public.wallet_purchases.channel is
  'MESITA-8078: where the purchase was started: null = the phone app, web = a browser, on rewards.mesita.ai or, with paid_by quick_checkout, on mesita.ai. Lead and followers alike. Written by wallet_open_purchase from the lead.';

-- ── 2. The link ────────────────────────────────────────────────────────────

create table public.voucher_links (
  purchase_id uuid primary key references public.wallet_purchases (id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  key_sealed text,
  browser_hash text not null check (browser_hash ~ '^[0-9a-f]{64}$'),
  address_hash text check (address_hash ~ '^[0-9a-f]{64}$'),
  language text not null default 'es' check (language in ('es', 'en')),
  payer_email text check (char_length(payer_email) between 3 and 254),
  email_version smallint not null default 1 check (email_version between 1 and 4),
  email_status text not null default 'waiting' check (email_status in ('waiting', 'pending', 'sent', 'failed')),
  email_tries smallint not null default 0 check (email_tries between 0 and 8),
  email_next_at timestamptz,
  email_sent_at timestamptz,
  email_error text check (char_length(email_error) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint voucher_links_pending_whole check (
    email_status <> 'pending' or (payer_email is not null and email_next_at is not null))
);
create index voucher_links_browser_idx on public.voucher_links (browser_hash, created_at desc);
create index voucher_links_email_due_idx on public.voucher_links (email_next_at) where email_status = 'pending';
alter table public.voucher_links enable row level security;
revoke all on table public.voucher_links from public, anon, authenticated;
grant all on table public.voucher_links to service_role;
create trigger voucher_links_set_updated_at before update on public.voucher_links
  for each row execute function internal.set_updated_at();

comment on table public.voucher_links is
  'MESITA-8110: the link of a Quick Checkout voucher, mesita.ai/v/<key>, one row per purchase, written in the same transaction as the purchase. The key is stored hashed and sealed, never in clear and never sent to Stripe. The payer''s email is never given to the place. EF-only.';
comment on column public.voucher_links.key_hash is
  'SHA-256 of the link''s key, which is 32 random bytes. No server key is in it, so a change of the service key kills no link. Kept after the voucher is taken, so the same link can say so.';
comment on column public.voucher_links.key_sealed is
  'The key, sealed, so the return page and the email can show the link. Null once taken.';
comment on column public.voucher_links.browser_hash is
  'SHA-256 of a secret the paying browser keeps. Only that browser reads the return page or changes the address.';
comment on column public.voucher_links.address_hash is
  'Keyed hash of the network address that started the purchase: wallet_quick_open counts its unpaid purchases at the place. Null once taken.';
comment on column public.voucher_links.payer_email is
  'The address typed at Stripe, or the one the paying browser changed it to. Null once taken.';
comment on column public.voucher_links.email_status is
  'waiting: nothing to send (not paid, no address, or taken). pending: the cron sends it at email_next_at. sent. failed: 8 tries.';

-- ── 3. The limits ──────────────────────────────────────────────────────────

insert into public.app_limits (key, max, window_seconds) values
  ('quick_checkout_starts_per_address_hour', 10, 3600),
  ('voucher_link_claims_per_account_day', 10, 86400)
on conflict (key) do nothing;

-- ── 4. Opening ─────────────────────────────────────────────────────────────

create or replace function public.wallet_quick_open(
  p_lead jsonb, p_limit_cents bigint, p_source text, p_key_hash text, p_key_sealed text,
  p_browser_hash text, p_address_hash text, p_language text,
  p_max_open integer, p_max_open_address integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_request uuid := (p_lead ->> 'request_id')::uuid;
  v_credit bigint := (p_lead ->> 'amount_cents')::bigint + coalesce((p_lead ->> 'bonus_cents')::bigint, 0);
  v_twin uuid;
  v_browser text;
  v_open integer;
  v_open_cents bigint;
  v_open_address integer;
  v_room bigint;
  v_answer jsonb;
begin
  if v_place is null or v_livemode is null or v_request is null or v_credit is null
     or p_key_sealed is null or p_browser_hash is null or p_address_hash is null
     or p_max_open is null or p_max_open_address is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  perform internal.place_capacity_lock(v_place);

  -- The same tap again: its own browser resumes it, nobody else learns of it.
  select p.id, l.browser_hash into v_twin, v_browser
    from public.wallet_purchases p left join public.voucher_links l on l.purchase_id = p.id
   where p.paid_by = 'quick_checkout' and p.request_id = v_request;
  if found then
    if v_browser is distinct from p_browser_hash then
      return jsonb_build_object('ok', false, 'code', 'request_used');
    end if;
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin);
  end if;

  -- Unpaid Quick purchases, for as long as they hold the place's room
  -- (internal.commerce_account_outstanding). Strangers may never hold much of
  -- it, and one address only a small part of what Quick Checkout may hold.
  select count(*), coalesce(sum(p.amount_cents + coalesce(p.bonus_cents, 0)), 0),
         count(*) filter (where l.address_hash = p_address_hash)
    into v_open, v_open_cents, v_open_address
    from public.wallet_purchases p join public.voucher_links l on l.purchase_id = p.id
   where p.place_id = v_place and p.livemode = v_livemode and p.paid_by = 'quick_checkout'
     and p.status in ('opening', 'open')
     and p.created_at > now() - make_interval(mins => coalesce(p.pay_window_minutes, 10) + 20);
  if v_open_address >= p_max_open_address then
    return jsonb_build_object('ok', false, 'code', 'address_busy');
  end if;
  -- The room this place would have with no unpaid Quick purchase: a quarter of
  -- it, not of the whole limit, or a place that sold most of its limit could
  -- lose the rest to people who never pay. The first one always passes, so a
  -- small place still sells.
  v_room := least(coalesce(public.place_credit_limit(v_place, v_livemode), 0), p_limit_cents)
            - (public.place_standard_outstanding(v_place, p_lead ->> 'currency', v_livemode) - v_open_cents);
  if v_open >= p_max_open or (v_open > 0 and (v_open_cents + v_credit) * 4 > v_room) then
    return jsonb_build_object('ok', false, 'code', 'quick_busy');
  end if;

  begin
    v_answer := public.wallet_open_purchase(
      p_lead || jsonb_build_object('consumer_id', null, 'channel', 'web', 'pay_source', 'card', 'pay_with', null),
      '[]'::jsonb, p_limit_cents);
    if (v_answer ->> 'ok')::boolean is not true then
      return v_answer;
    end if;
    update public.wallet_purchases set paid_by = 'quick_checkout', source = p_source
     where id = (v_answer ->> 'purchase_id')::uuid;
    insert into public.voucher_links (purchase_id, key_hash, key_sealed, browser_hash, address_hash, language)
    values ((v_answer ->> 'purchase_id')::uuid, p_key_hash, p_key_sealed, p_browser_hash, p_address_hash, coalesce(p_language, 'es'));
  exception when unique_violation then
    -- The same request at another place at the same moment. The block undid
    -- the purchase.
    return jsonb_build_object('ok', false, 'code', 'request_used');
  end;
  return v_answer;
end;
$function$;
comment on function public.wallet_quick_open(jsonb, bigint, text, text, text, text, text, text, integer, integer) is
  'MESITA-8110: opens a Quick Checkout purchase with no owner, and its link, in one transaction. Codes: bad_request, duplicate (same request and browser, with purchase_id), request_used, address_busy (p_max_open_address unpaid from one address at the place), quick_busy (p_max_open unpaid, or more than a quarter of the room the place has without them), and wallet_open_purchase''s own refusals (place_cap). Service role only.';

-- ── 5. What the link is worth now ──────────────────────────────────────────

create or replace function public.voucher_link_state(p_purchase_id uuid)
 returns jsonb
 language plpgsql
 stable
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  l public.voucher_links;
  v_account text;
  v_state text;
begin
  select * into v from public.wallet_purchases where id = p_purchase_id and paid_by = 'quick_checkout';
  if not found then
    return null;
  end if;
  select * into l from public.voucher_links where purchase_id = v.id;
  select a.status into v_account from public.commerce_accounts a where a.id = v.commerce_account_id;
  v_state := case
    when v.claimed_at is not null then 'taken'
    when v.status in ('opening', 'open') then 'waiting'
    when v.status in ('failed', 'expired') then 'expired'
    when v.status = 'refunded' then 'refunded'
    when v.status = 'needs_review' then 'checking'
    -- A dispute that is over no longer blocks: won, or lost with the lost part
    -- already taken off (partly_refunded).
    when v.dispute_status is not null and v.dispute_status not in ('won', 'warning_closed')
         and not (v.dispute_status in ('lost', 'charge_refunded') and v.status = 'partly_refunded') then 'disputed'
    else 'ready' end;
  return jsonb_build_object(
    'purchase_id', v.id, 'place_id', v.place_id, 'voucher', v.voucher, 'currency', v.currency, 'livemode', v.livemode,
    'state', v_state,
    -- An ended Merchant account pays the credit back as money.
    'kind', case when v_account = 'open' then 'credit' else 'refund' end,
    -- wallet_refund_purchase's own arithmetic.
    'price_left_cents', v.amount_cents - v.refunded_cents,
    'bonus_left_cents', v.bonus_cents - (v.bonus_cents * v.refunded_cents) / v.amount_cents,
    'bonus_at', (select min(e.available_at) from public.wallet_entries e
                  where e.purchase_id = v.id and e.kind = 'bonus' and e.amount_cents > 0),
    'claimed', v.claimed_at is not null, 'consumer_id', v.consumer_id,
    'email_status', l.email_status, 'email_version', l.email_version);
end;
$function$;
comment on function public.voucher_link_state(uuid) is
  'MESITA-8110: a Quick Checkout voucher as its link sees it, null for any other purchase. state: waiting, expired, refunded, checking, disputed, taken, ready. kind: credit, or refund once the place''s Merchant account ended. Amounts are what is left after refunds. consumer_id is for the server only. Reads only.';

-- ── 6. Settling ────────────────────────────────────────────────────────────

create or replace function internal.voucher_link_email_ok(p_email text)
 returns boolean
 language sql
 immutable
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce(char_length(p_email) <= 254 and p_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$', false);
$function$;
revoke all on function internal.voucher_link_email_ok(text) from public, anon, authenticated;

create or replace function public.wallet_quick_settle(
  p_purchase_id uuid, p_session_id text, p_payment_intent text,
  p_available_at timestamptz, p_bonus_available_at timestamptz,
  p_gone_cents integer default 0, p_gone_reason text default 'refund',
  p_dispute_status text default null, p_disputed_at timestamptz default null,
  p_email text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v public.wallet_purchases;
  l public.voucher_links;
  v_credit jsonb;
  v_gone jsonb;
begin
  if p_session_id is null or p_payment_intent is null or p_available_at is null or p_bonus_available_at is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v from public.wallet_purchases where id = p_purchase_id and paid_by = 'quick_checkout' for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select * into l from public.voucher_links where purchase_id = v.id for update;
  if not found then
    raise exception 'wallet_quick_settle: purchase % has no link, so nobody could take its credit', v.id;
  end if;
  if v.stripe_checkout_session_id is null then
    update public.wallet_purchases set stripe_checkout_session_id = p_session_id where id = v.id;
  elsif v.stripe_checkout_session_id <> p_session_id then
    return jsonb_build_object('ok', false, 'code', 'session_mismatch');
  end if;

  perform set_config('mesita.quick_settle', 'on', true);
  v_credit := public.wallet_credit_purchase(v.id, p_payment_intent, p_available_at, p_bonus_available_at);
  perform set_config('mesita.quick_settle', '', true);
  if (v_credit ->> 'ok')::boolean is not true then
    raise exception 'wallet_quick_settle: purchase % not credited: %', v.id, v_credit ->> 'code';
  end if;
  if p_dispute_status is not null then
    update public.wallet_purchases
       set dispute_status = p_dispute_status, disputed_at = coalesce(greatest(disputed_at, p_disputed_at), now()), updated_at = now()
     where id = v.id and dispute_status is distinct from p_dispute_status
       -- Stripe was read before the lock, so an older read may arrive after the
       -- dispute ended: it never reopens it. A dispute opened later does.
       and not (coalesce(dispute_status, '') in ('won', 'lost', 'warning_closed', 'charge_refunded')
                and p_dispute_status not in ('won', 'lost', 'warning_closed', 'charge_refunded')
                and coalesce(p_disputed_at <= disputed_at, true));
  end if;
  -- In the same transaction as the credit: nobody ever sees credit of a
  -- payment that was already given back. Cumulative, so a repeat adds nothing.
  if coalesce(p_gone_cents, 0) > 0 then
    v_gone := public.wallet_refund_purchase(v.id, p_gone_cents, p_gone_reason);
    if (v_gone ->> 'ok')::boolean is not true then
      raise exception 'wallet_quick_settle: purchase % refund not applied: %', v.id, v_gone ->> 'code';
    end if;
  end if;
  -- A courtesy: an address that does not fit is left out, never an error that
  -- would undo the credit.
  if v.claimed_at is null and l.payer_email is null and internal.voucher_link_email_ok(p_email) then
    update public.voucher_links set payer_email = p_email, email_status = 'pending', email_next_at = now()
     where purchase_id = v.id;
  end if;
  return jsonb_build_object('ok', true, 'outcome', v_credit ->> 'outcome', 'state', public.voucher_link_state(v.id));
end;
$function$;
comment on function public.wallet_quick_settle(uuid, text, text, timestamptz, timestamptz, integer, text, text, timestamptz, text) is
  'MESITA-8110: the one way a Quick Checkout purchase becomes paid. Credits it once with no owner, applies what Stripe already gave back or disputes, and queues the email, in one transaction. Safe to repeat. The caller has checked account, session, amount, currency and mode with Stripe. Codes: bad_request, not_found, session_mismatch. Raises when the purchase has no link. Service role only.';

-- ── 7. Taking it ───────────────────────────────────────────────────────────

create or replace function public.wallet_voucher_claim(p_key_hash text, p_consumer_id uuid, p_livemode boolean)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_id uuid;
  v public.wallet_purchases;
  a public.commerce_accounts;
  v_state jsonb;
  v_answer jsonb;
  v_bonus_at timestamptz;
  v_share bigint;
  v_nameless public.commerce_refunds;
  v_take bigint;
  v_stop text;
  v_refund uuid;
  v_notification uuid;
begin
  if p_key_hash is null or p_consumer_id is null or p_livemode is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select l.purchase_id into v_id from public.voucher_links l where l.key_hash = p_key_hash;
  select * into v from public.wallet_purchases where id = v_id for update;
  -- Asked again under the lock: a new address may just have replaced the key.
  perform 1 from public.voucher_links l where l.purchase_id = v.id and l.key_hash = p_key_hash for update;
  if not found or v.livemode is distinct from p_livemode then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  v_state := public.voucher_link_state(v.id);
  v_answer := jsonb_build_object('ok', true, 'purchase_id', v.id, 'place_id', v.place_id, 'voucher', v.voucher,
    'currency', v.currency, 'kind', v_state ->> 'kind', 'price_left_cents', v_state -> 'price_left_cents',
    'bonus_left_cents', v_state -> 'bonus_left_cents', 'bonus_at', v_state -> 'bonus_at');
  if v.claimed_at is not null then
    if v.consumer_id = p_consumer_id then
      return v_answer || jsonb_build_object('outcome', 'already_claimed');
    end if;
    return jsonb_build_object('ok', false, 'code', 'claimed');
  end if;
  if v_state ->> 'state' <> 'ready' then
    return jsonb_build_object('ok', false, 'code',
      case when v_state ->> 'state' in ('refunded', 'disputed') then v_state ->> 'state' else 'not_paid' end);
  end if;

  perform public.wallet_lock(p_consumer_id, v.place_id);
  perform internal.place_capacity_lock(v.place_id);
  select * into a from public.commerce_accounts where id = v.commerce_account_id for update;
  v_answer := v_answer || jsonb_build_object('kind', case when a.status = 'open' then 'credit' else 'refund' end);
  v_bonus_at := (v_state ->> 'bonus_at')::timestamptz;
  select coalesce(sum(e.amount_cents), 0) into v_share from public.wallet_entries e where e.purchase_id = v.id;

  if a.status <> 'open' then
    -- The account ended: this voucher is part of the refund row that names
    -- nobody, and the claim puts a name on its part.
    if exists (select 1 from public.commerce_refunds r
                where r.commerce_account_id = a.id and r.consumer_id = p_consumer_id
                  and internal.commerce_refund_sent(r.payout_id)) then
      v_stop := 'refund_sent';
    elsif a.status in ('clearing', 'settled') then
      select * into v_nameless from public.commerce_refunds r
       where r.commerce_account_id = a.id and r.consumer_id is null
         and r.currency = v.currency and r.livemode = v.livemode for update;
      v_take := least(v_share, coalesce(v_nameless.amount_cents, 0));
      -- Paid after the place paid Mesita, and so not in what it paid: taking
      -- it would take another voucher's refund.
      if v_take <= 0
         or (v.paid_at > coalesce((select d.paid_at from public.commerce_debt_payments d
                                    where d.commerce_account_id = a.id and d.status in ('clearing', 'settled')),
                                  a.settled_at, 'infinity')
             and coalesce((select c.amount_cents from internal.commerce_account_credit(a.id, a.owed_currency, a.livemode) c
                            where c.consumer_id is null), 0) > v_nameless.amount_cents) then
        v_stop := 'paid_late';
      end if;
    end if;
    if v_stop is not null then
      -- Nothing is given, so it can still be taken, and staff hear of it.
      perform public.wallet_note_finding('voucher_unclaimed_after_close', 'purchase', v.id,
        jsonb_build_object('place_id', v.place_id, 'commerce_account_id', a.id, 'reason', v_stop,
                           'currency', v.currency, 'amount_cents', v_share));
      return jsonb_build_object('ok', false, 'code', 'place_closed');
    end if;
  end if;

  -- The purchase first: wallet_entries_append_only lets its credit follow.
  update public.wallet_purchases set consumer_id = p_consumer_id, claimed_at = now(), updated_at = now() where id = v.id;
  update public.wallet_entries set consumer_id = p_consumer_id where purchase_id = v.id and consumer_id is null;
  update public.voucher_links
     set key_sealed = null, address_hash = null, payer_email = null, email_next_at = null, email_error = null,
         email_status = case when email_status = 'pending' then 'waiting' else email_status end
   where purchase_id = v.id;

  if a.status in ('payment_due', 'in_collection') then
    -- The debt follows the ledger: the amount moves from nobody's refund to
    -- this person's, and the total stays.
    perform public.commerce_account_debt_sync(a.id);
  elsif a.status in ('clearing', 'settled') then
    -- The place has paid: the total is fixed, and only its split changes.
    perform set_config('mesita.voucher_claim', 'on', true);
    update public.commerce_refunds set amount_cents = amount_cents - v_take where id = v_nameless.id;
    insert into public.commerce_refunds (commerce_account_id, consumer_id, amount_cents, currency, livemode)
    values (a.id, p_consumer_id, v_take, a.owed_currency, a.livemode)
    on conflict on constraint commerce_refunds_one_per_guest
       do update set amount_cents = public.commerce_refunds.amount_cents + excluded.amount_cents;
    perform set_config('mesita.voucher_claim', '', true);
  end if;

  -- Telling the person never undoes the claim.
  begin
    if a.status = 'open' then
      v_notification := public.wallet_notify_purchase_credited(v.id, case when v_bonus_at > now() then v_bonus_at end);
      -- The bonus landed before they took it, and the notice above has it: the
      -- cron's own row for that moment is written here, so it is not pushed as
      -- news. Same key as wallet_notify_ready_credit_rows, which looks back a day.
      if v_bonus_at <= now() and v_bonus_at > now() - interval '1 day' and (v_state ->> 'bonus_left_cents')::integer > 0 then
        insert into public.consumer_notifications (consumer_id, kind, payload)
        select p_consumer_id, 'credit_ready', jsonb_strip_nulls(jsonb_build_object(
                 'key', concat_ws('|', p_consumer_id, v.place_id, v.currency, case when v.livemode then 'live' else 'test' end,
                                  extract(epoch from v_bonus_at)::bigint),
                 'place_id', v.place_id, 'place_name', nullif(nullif(btrim(pl.name), ''), '(unnamed)'),
                 'place_photo_url', nullif(pl.photos[1], ''),
                 'amount_cents', v_state -> 'bonus_left_cents', 'currency', v.currency, 'ready_at', v_bonus_at))
          from public.places pl where pl.id = v.place_id
        on conflict do nothing;
      end if;
    else
      select r.id into v_refund from public.commerce_refunds r
       where r.commerce_account_id = a.id and r.consumer_id = p_consumer_id;
      perform internal.refund_notice(case when a.status in ('clearing', 'settled') then 'refund_funded' else 'credit_locked' end,
                                     v_refund, v_refund::text);
    end if;
    perform internal.realtime_tell_guest(p_consumer_id, 'balance', v.place_id);
  exception when others then
    raise warning 'wallet_voucher_claim: notices not written for %: %', v.id, sqlerrm;
  end;
  return v_answer || jsonb_strip_nulls(jsonb_build_object('outcome', 'claimed', 'notification_id', v_notification, 'refund_id', v_refund));
end;
$function$;
comment on function public.wallet_voucher_claim(text, uuid, boolean) is
  'MESITA-8110: gives a Quick Checkout voucher to the person who opened its link: the purchase and every ledger entry of it, at the times they already had. Once; the same person again is already_claimed. kind credit, or refund when the place''s Merchant account ended: then their part of the refund that named nobody becomes theirs. Codes: bad_request, gone, claimed, not_paid, refunded, disputed, place_closed (with a voucher_unclaimed_after_close finding). Service role only.';

-- ── 8. The email ───────────────────────────────────────────────────────────

create or replace function public.voucher_link_email_replace(
  p_purchase_id uuid, p_browser_hash text, p_email text, p_key_hash text, p_key_sealed text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  l public.voucher_links;
  v_state text;
begin
  if p_key_sealed is null or not internal.voucher_link_email_ok(p_email) then
    return jsonb_build_object('ok', false, 'code', 'email');
  end if;
  perform 1 from public.wallet_purchases where id = p_purchase_id and paid_by = 'quick_checkout' for update;
  select * into l from public.voucher_links where purchase_id = p_purchase_id for update;
  if not found or l.browser_hash is distinct from p_browser_hash then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  v_state := public.voucher_link_state(p_purchase_id) ->> 'state';
  if v_state <> 'ready' then
    return jsonb_build_object('ok', false, 'code',
      case v_state when 'taken' then 'claimed' when 'refunded' then 'refunded' when 'disputed' then 'disputed' else 'not_ready' end);
  end if;
  if l.email_version >= 4 then
    return jsonb_build_object('ok', false, 'code', 'too_many_changes');
  end if;
  -- The old key is gone at commit, and its link with it.
  update public.voucher_links
     set key_hash = p_key_hash, key_sealed = p_key_sealed, payer_email = p_email, email_version = email_version + 1,
         email_status = 'pending', email_tries = 0, email_next_at = now(), email_sent_at = null, email_error = null
   where purchase_id = p_purchase_id;
  return jsonb_build_object('ok', true, 'email_version', l.email_version + 1);
end;
$function$;
comment on function public.voucher_link_email_replace(uuid, text, text, text, text) is
  'MESITA-8110: the paying browser sends the link to another address (or again to the same one), 3 times at most, while the voucher is not taken. The key changes with it, so the old link stops working. Codes: email, gone, not_ready, claimed, refunded, disputed, too_many_changes. Service role only.';

create or replace function public.voucher_link_email_take(p_purchase_id uuid default null, p_limit integer default 20)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  l public.voucher_links;
  v_state jsonb;
  v_rows jsonb := '[]'::jsonb;
begin
  for l in
    select * from public.voucher_links x
     where x.email_status = 'pending' and x.email_next_at <= now()
       and (p_purchase_id is null or x.purchase_id = p_purchase_id)
     order by x.email_next_at
     limit least(greatest(coalesce(p_limit, 20), 0), 100)
       for update skip locked
  loop
    v_state := public.voucher_link_state(l.purchase_id);
    if v_state ->> 'state' in ('disputed', 'checking') then
      update public.voucher_links set email_next_at = now() + interval '1 hour' where purchase_id = l.purchase_id;
    elsif v_state ->> 'state' <> 'ready' then
      update public.voucher_links set email_status = 'waiting', email_next_at = null where purchase_id = l.purchase_id;
    elsif l.email_tries >= 8 then
      update public.voucher_links set email_status = 'failed', email_next_at = null where purchase_id = l.purchase_id;
    else
      -- Its next time moves before it is sent, so no two workers send it, and
      -- a worker that dies leaves it due again: 5, 10, 20 minutes and so on.
      update public.voucher_links
         set email_tries = l.email_tries + 1, email_next_at = now() + make_interval(mins => 5 * (2 ^ l.email_tries)::integer)
       where purchase_id = l.purchase_id;
      v_rows := v_rows || jsonb_build_array(jsonb_build_object(
        'purchase_id', l.purchase_id, 'version', l.email_version, 'email', l.payer_email, 'language', l.language,
        'key_sealed', l.key_sealed, 'place_id', v_state -> 'place_id',
        'place_name', (select pl.name from public.places pl where pl.id = (v_state ->> 'place_id')::uuid),
        'kind', v_state -> 'kind', 'currency', v_state -> 'currency', 'livemode', v_state -> 'livemode',
        'price_left_cents', v_state -> 'price_left_cents', 'bonus_left_cents', v_state -> 'bonus_left_cents',
        'bonus_at', v_state -> 'bonus_at'));
    end if;
  end loop;
  return v_rows;
end;
$function$;
comment on function public.voucher_link_email_take(uuid, integer) is
  'MESITA-8110: the voucher emails due now, each one counted as a try and given its next time first. Answers a list. A voucher that is not ready is not emailed: it waits an hour while disputed or checked, and leaves the queue otherwise. Service role only.';

create or replace function public.voucher_link_email_mark(p_purchase_id uuid, p_version integer, p_status text, p_error text default null)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_status text;
begin
  if p_status is null or p_status not in ('sent', 'error') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  update public.voucher_links
     set email_status = case when p_status = 'sent' then 'sent' when email_tries >= 8 then 'failed' else 'pending' end,
         email_next_at = case when p_status = 'error' and email_tries < 8 then email_next_at end,
         email_sent_at = case when p_status = 'sent' then now() else email_sent_at end,
         email_error = case when p_status = 'error' then left(coalesce(p_error, 'unknown'), 500) end
   where purchase_id = p_purchase_id and email_version = p_version and email_status = 'pending'
  returning email_status into v_status;
  return jsonb_build_object('ok', true, 'email_status', v_status);
end;
$function$;
comment on function public.voucher_link_email_mark(uuid, integer, text, text) is
  'MESITA-8110: what became of one email taken by voucher_link_email_take: sent, or error (tried again, failed after 8). Writes nothing when the address changed or the voucher was taken meanwhile. Service role only.';

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.wallet_quick_open(jsonb, bigint, text, text, text, text, text, text, integer, integer)',
    'public.voucher_link_state(uuid)',
    'public.wallet_quick_settle(uuid, text, text, timestamptz, timestamptz, integer, text, text, timestamptz, text)',
    'public.wallet_voucher_claim(text, uuid, boolean)',
    'public.voucher_link_email_replace(uuid, text, text, text, text)',
    'public.voucher_link_email_take(uuid, integer)',
    'public.voucher_link_email_mark(uuid, integer, text, text)']::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$grants$;

-- ── 9. The five functions that change ──────────────────────────────────────

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- Whatever an event says of itself, a Quick purchase is credited only
      -- after wallet_quick_settle's checks.
      ('public.wallet_credit_purchase(uuid, text, timestamptz, timestamptz)'::regprocedure,
       E'  perform public.wallet_lock(v.consumer_id, v.place_id);\n',
       E'  -- MESITA-8110: a Quick Checkout purchase is credited by its own settle only.\n'
       || E'  if v.paid_by = ''quick_checkout'' and coalesce(current_setting(''mesita.quick_settle'', true), '''') <> ''on'' then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''quick_settle_only'');\n'
       || E'  end if;\n'
       || E'  perform public.wallet_lock(v.consumer_id, v.place_id);\n'),
      ('public.wallet_refund_purchase(uuid, integer, text)'::regprocedure,
       E'  v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);\n',
       E'  if v.paid_by = ''quick_checkout'' and v.claimed_at is null then\n'
       || E'    -- MESITA-8110: nobody holds it yet, so there is no balance to read. What\n'
       || E'    -- can go back is this purchase''s own landed credit.\n'
       || E'    select greatest(coalesce(sum(amount_cents), 0), 0)::integer into v_avail\n'
       || E'      from public.wallet_entries where purchase_id = v.id and available_at <= v_read_at;\n'
       || E'  else\n'
       || E'    v_avail := greatest(coalesce(v_avail, 0) - v_bill_held, 0);\n'
       || E'  end if;\n'),
      ('internal.wallet_entries_append_only()'::regprocedure,
       E'  raise exception ''wallet_entries is append-only (MESITA-3097)'';\n',
       E'  -- MESITA-8110: and the claim of a Quick Checkout voucher naming its owner.\n'
       || E'  -- The claim writes the purchase first, so this passes only inside one.\n'
       || E'  if old.consumer_id is null and new.consumer_id is not null\n'
       || E'     and (to_jsonb(new) - ''consumer_id'') = (to_jsonb(old) - ''consumer_id'')\n'
       || E'     and exists (select 1 from public.wallet_purchases p\n'
       || E'                  where p.id = new.purchase_id and p.paid_by = ''quick_checkout''\n'
       || E'                    and p.claimed_at is not null and p.consumer_id = new.consumer_id) then\n'
       || E'    return new;\n'
       || E'  end if;\n'
       || E'  raise exception ''wallet_entries is append-only (MESITA-3097)'';\n'),
      ('public.wallet_dispute_hold_close(text, text, text, timestamptz)'::regprocedure,
       E'  if v.consumer_id is null then\n    return jsonb_build_object(''ok'', true, ''outcome'', ''no_guest'', ''purchase_id'', v.id);\n  end if;\n',
       E'  -- MESITA-8110: a Quick Checkout voucher nobody took yet keeps the record too,\n'
       || E'  -- or an open that arrives after the claim would hold its credit for good.\n'
       || E'  if v.consumer_id is null and (v.paid_by <> ''quick_checkout'' or v.claimed_at is not null) then\n'
       || E'    return jsonb_build_object(''ok'', true, ''outcome'', ''no_guest'', ''purchase_id'', v.id);\n  end if;\n'),
      ('internal.commerce_refunds_guard()'::regprocedure,
       E'  if exists (select 1 from public.commerce_accounts a\n',
       E'  -- MESITA-8110: a claimed voucher moves from the refund that names nobody to\n'
       || E'  -- its owner''s. commerce_refunds_whole still holds the total.\n'
       || E'  if coalesce(current_setting(''mesita.voucher_claim'', true), '''') <> ''on''\n'
       || E'     and exists (select 1 from public.commerce_accounts a\n')
    ) as t (f, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.f);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-8110: % no longer reads the known way', r.f;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;
