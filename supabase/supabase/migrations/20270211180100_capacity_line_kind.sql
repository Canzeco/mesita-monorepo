-- MESITA-7712 (A1) — Capacity lines get a kind: standard or special.
--
-- A row of place_credit_lines is capacity: how much prepaid balance guests may
-- hold at a place. Until today there was one sort, the balance limit a place
-- sells its own credit under. This adds a second, Special capacity: room for
-- credit Mesita pays the place for up front. The sale that uses it is a later
-- migration; here there are only the lines and their two pipelines.
--
--   standard   every row that exists today, and every caller that names no
--              kind. The balance limit, exactly as it was.
--   special    requested, decided and put live on its own, through the same
--              steps (request → Mesita decides → live once Stripe charges),
--              under its own terms (credit_terms special-2026-12).
--
-- The two never touch: one request may wait per Commerce account, Stripe mode
-- AND kind; a decision names the kind it decides and is refused
-- (kind_mismatch) on a row of the other; a row's kind never changes.
--
-- NOTHING THAT EXISTS CHANGES. No signature is dropped: each function that
-- learns the kind gets a second form with p_kind, and the form deployed
-- callers use answers for 'standard'. Production holds no line today.
--
-- Every reader of place_credit_lines, and what it does with the kind
-- (tests/database/capacity_kind_readers.test.sql holds the same list):
--
--   place_credit_lines_live(place, mode)         standard only (the form below)
--   place_credit_lines_live(place, mode, kind)   the kind asked for
--   place_credit_limit_info / place_credit_limit / place_credit_line_chain /
--   place_credit_room_batch / wallet_bid_place_room / wallet_bid_places_room /
--   wallet_bid_open                              unchanged: they read the
--              two-argument form, so the limit stays the STANDARD limit and a
--              live special line raises none of them.
--   place_special_limit(place, mode)             new: Σ live special lines.
--   admin_decide_credit_line, admin_grant_credit_line, admin_credit_lines
--                                                take the kind (below).
--   place_credit_line_accept                     the row's own kind: the
--              limits it answers are that kind's.
--   internal.wallet_entry_link_lines             standard lines only: every
--              entry written today is credit a place sold.
--   wallet_open_purchase                         the standard check as it
--              was, plus the summed check (below).
--   internal.commerce_account_outstanding, wallet_place_outstanding,
--   place_money_summary, admin_place_closure_statement
--                                                not filtered: they sum what
--              the place owes its guests on the ledger, whatever capacity the
--              credit was sold under. They read no line.
--   commerce_account_terminate                   not filtered: ending the
--              Commerce account withdraws every waiting request and ends
--              every capacity, of both kinds.
--   commerce_case_file                           not filtered: it reads the
--              company facts a request carried, whichever request.
--   place_currency_open                          not filtered: an approved
--              line of either kind locks the place's currency.
--   catalog_rank_lanes, map_rank_lanes           not filtered: "the place's
--              Commerce account is active" is an accepted line of either
--              kind (the twin of commerceActivePlaces); guests spend credit
--              of either kind by paying the bill.
--   internal.commerce_guarantor_ok / place_credit_lines_need_guarantor /
--   place_credit_lines_born_accepted / place_credit_lines_guard
--                                                not filtered: the guarantor
--              signs the Commerce account, and the frozen record and the
--              state machine are every line's.
--   admin_reset_database, internal.commerce_accounts_backfill
--                                                not filtered: table-wide
--              housekeeping.
--   place_credit_line_include                    refuses always (MESITA-7407);
--              a line that comes with a signature would be standard.

-- ── 1. The column ──────────────────────────────────────────────────────────

alter table public.place_credit_lines
  add column kind text not null default 'standard'
    constraint place_credit_lines_kind_check check (kind in ('standard', 'special'));

comment on column public.place_credit_lines.kind is
  'MESITA-7712: which capacity this line is. standard = the balance limit, the credit a place sells to its guests (every row before this column). special = Special capacity, room for credit Mesita pays the place for up front. Set on insert, never changed (place_credit_lines_kind_fixed). Each kind is requested, decided and put live on its own; place_credit_limit counts standard lines only, place_special_limit special ones.';

create or replace function internal.place_credit_line_kind_fixed()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  raise exception '%: a line never changes its kind', tg_table_name using errcode = 'check_violation';
end;
$function$;
revoke all on function internal.place_credit_line_kind_fixed() from public, anon, authenticated;
comment on function internal.place_credit_line_kind_fixed() is
  'MESITA-7712: BEFORE UPDATE OF kind on place_credit_lines. Refuses any change: a standard line never becomes special, nor the reverse.';

create trigger place_credit_lines_kind_fixed before update of kind on public.place_credit_lines
  for each row when (old.kind is distinct from new.kind)
  execute function internal.place_credit_line_kind_fixed();

-- One waiting request per Commerce account, Stripe mode and kind: a standard
-- and a special request may wait side by side. The name is kept: the request
-- door reads it off the unique violation (credit-line-send.ts).
drop index public.place_credit_lines_one_pending;
create unique index place_credit_lines_one_pending
  on public.place_credit_lines (commerce_account_id, livemode, kind) where status = 'pending';

comment on table public.place_credit_lines is
  'MESITA-5409, MESITA-7712: a place''s capacity lines, of two kinds (kind): standard, its balance limit, and special, Special capacity. The frozen terms (usd_cents, currency, fx_rate, fx_date, fx_source, local_cents, fee range, terms_version, text_sha256, signer) and the kind never change; status moves pending → approved | rejected | withdrawn, and a line ends with its Commerce account. Balance limit = Σ local_cents of live standard lines in the livemode and the place''s currency (place_credit_limit_info); Special capacity = the same sum over special lines (place_special_limit). One pending per Commerce account, livemode and kind. RLS on, no policy: Edge Functions only.';

-- ── 2. The terms a special request accepts ─────────────────────────────────

-- PLACEHOLDER (MESITA-7712): a short text so the acceptance step has a version
-- and a hash to record. A lawyer writes the real one before Special capacity
-- is offered to any place; that text is a new version in its own migration,
-- and a line accepted at this one keeps it.
insert into public.credit_terms (version, text, sha256)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex')
  from (values
    ('special-2026-12', $terms$Mesita Special capacity terms (version special-2026-12)

This is a placeholder text. A full text will replace it, under a new version, before Special capacity is offered to any place.

1. What it is. Special capacity is the most prepaid balance that Mesita may pay your place for up front, and that guests may then hold at your place at once. It is apart from your balance limit: neither adds to the other.

2. Requesting. Sending a request accepts these terms for your place. Mesita may approve or reject it. Until then you may withdraw it.

3. Going live. Approved Special capacity goes live as soon as your Stripe account takes payments, or at once when it already does. It is stated in US dollars and converted to your place's currency at the European Central Bank (ECB) rate of the day it goes live. That local amount is then fixed: later exchange rates never change it.

4. The balance is your obligation. Every balance a guest holds at your place is owed by your place in food. You honour it for in-person visits at your place, at its full value and at your normal menu prices, and it never expires.

5. Ending. Special capacity ends when your Commerce account is terminated. Balance guests already hold stays owed until it is spent.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

-- ── 3. The live lines, by kind ─────────────────────────────────────────────

create or replace function public.place_credit_lines_live(p_place_id uuid, p_livemode boolean, p_kind text)
 returns setof public.place_credit_lines
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select l.*
    from public.place_credit_lines l
    join public.places p on p.id = l.place_id
    join public.commerce_accounts a on a.id = l.commerce_account_id and a.status = 'open'
   where l.place_id = p_place_id
     and l.livemode = p_livemode
     and l.kind = p_kind
     and l.status = 'approved'
     and l.accepted_at is not null
     and l.ended_at is null
     and l.currency = lower(p.currency)
   order by l.signed_at, l.id;
$function$;
revoke all on function public.place_credit_lines_live(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.place_credit_lines_live(uuid, boolean, text) to service_role;
comment on function public.place_credit_lines_live(uuid, boolean, text) is
  'MESITA-7712: the live lines of one kind (standard or special) of a place in one livemode, oldest first (signed_at, id): in the open Commerce account, approved, gone live, not ended, in the place''s currency. A null or unknown kind answers nothing. Service role only.';

-- The form every reader of the limit calls: the standard lines, as before.
create or replace function public.place_credit_lines_live(p_place_id uuid, p_livemode boolean)
 returns setof public.place_credit_lines
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select l.*
    from public.place_credit_lines_live(p_place_id, p_livemode, 'standard') l
   order by l.signed_at, l.id;
$function$;
comment on function public.place_credit_lines_live(uuid, boolean) is
  'MESITA-5409, MESITA-6751, MESITA-7712: the STANDARD lines that make a place''s balance limit in one livemode, oldest first (signed_at, id): approved, gone live, not ended, in the place''s currency. A special line is never here, so place_credit_limit_info, place_credit_limit, place_credit_line_chain and the room every sale reads ignore Special capacity. Service role only.';

create or replace function public.place_special_limit(p_place_id uuid, p_livemode boolean)
 returns bigint
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce((select sum(l.local_cents)
                     from public.place_credit_lines_live(p_place_id, p_livemode, 'special') l), 0)::bigint
    from public.places p
   where p.id = p_place_id;
$function$;
revoke all on function public.place_special_limit(uuid, boolean) from public, anon, authenticated;
grant execute on function public.place_special_limit(uuid, boolean) to service_role;
comment on function public.place_special_limit(uuid, boolean) is
  'MESITA-7712: the place''s Special capacity in cents in one livemode: Σ local_cents of its live special lines, in the place''s currency; 0 with none, null when no such place. The twin of place_credit_limit(place, livemode), which counts standard lines only. Service role only.';

-- ── 4. The decision names its kind ─────────────────────────────────────────

create or replace function public.admin_decide_credit_line(p_line_id uuid, p_action text, p_note text, p_admin uuid, p_kind text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_limit bigint;
begin
  -- MESITA-7407: a limit only grows, so there is no 'end'.
  if p_action is null or p_action not in ('approve', 'reject') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is not null and length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_kind is null or p_kind not in ('standard', 'special') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into v_line from public.place_credit_lines where id = p_line_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-7712: the caller names the pipeline it decides in, and the row must
  -- be of it. Nothing is written, so a decision meant for one kind never
  -- lands on a line of the other.
  if v_line.kind <> p_kind then
    return jsonb_build_object('ok', false, 'code', 'kind_mismatch', 'kind', v_line.kind);
  end if;
  if v_line.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'not_pending', 'status', v_line.status);
  end if;
  if p_action = 'reject' and v_note is null then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if p_action = 'approve' then
    -- MESITA-7123: a line of a terminated Commerce account is history.
    if v_line.commerce_account_id is distinct from internal.commerce_account_open_id(v_line.place_id) then
      return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
    end if;
    select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
    if v_place_currency is distinct from v_line.currency then
      return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                                'line_currency', v_line.currency, 'place_currency', v_place_currency);
    end if;
    -- MESITA-7125: the text asks for a guarantor and none has signed it.
    if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then
      return jsonb_build_object('ok', false, 'code', 'needs_guarantor');
    end if;
  end if;
  update public.place_credit_lines
     set status = case p_action when 'approve' then 'approved' else 'rejected' end,
         decided_by = p_admin, decided_at = now(), decision_note = v_note
   where id = p_line_id;
  -- Deciding moves no limit: place_credit_line_accept does, once Stripe is ready.
  -- MESITA-7712: the limit of the line's own kind.
  v_limit := case v_line.kind when 'special' then public.place_special_limit(v_line.place_id, v_line.livemode) else public.place_credit_limit(v_line.place_id, v_line.livemode) end;
  return jsonb_build_object('ok', true, 'line_id', p_line_id, 'place_id', v_line.place_id,
                            'limit_before_cents', v_limit, 'limit_after_cents', v_limit);
end;
$function$;
revoke all on function public.admin_decide_credit_line(uuid, text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.admin_decide_credit_line(uuid, text, text, uuid, text) to service_role;
comment on function public.admin_decide_credit_line(uuid, text, text, uuid, text) is
  'MESITA-5409, MESITA-7407, MESITA-7712: approve or reject a pending request of the kind named (standard or special), under its row lock. A row of the other kind is refused with kind_mismatch and nothing is written. Approving needs no Stripe: the line goes live through place_credit_line_accept once Stripe takes payments. The limits answered are the line''s own kind''s. There is no end: capacity only grows.';

-- The form deployed callers use: it decides in the standard pipeline.
create or replace function public.admin_decide_credit_line(p_line_id uuid, p_action text, p_note text, p_admin uuid)
 returns jsonb
 language sql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select public.admin_decide_credit_line(p_line_id, p_action, p_note, p_admin, 'standard');
$function$;
comment on function public.admin_decide_credit_line(uuid, text, text, uuid) is
  'MESITA-5409, MESITA-7407, MESITA-7712: approve or reject a pending STANDARD request (a balance limit): admin_decide_credit_line(…, ''standard''). A special line is refused with kind_mismatch.';

-- ── 5. A grant names its kind ──────────────────────────────────────────────

create or replace function public.admin_grant_credit_line(p_place_id uuid, p_livemode boolean, p_local_cents bigint, p_note text, p_admin uuid, p_admin_email text, p_kind text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_currency text;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_fee record;
  v_id uuid;
  v_before bigint;
begin
  if p_kind is null or p_kind not in ('standard', 'special') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if v_note is null or length(v_note) > 500 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  if p_local_cents is null or p_local_cents <= 0 or p_local_cents > 100000000000 then
    return jsonb_build_object('ok', false, 'code', 'bad_amount');
  end if;
  select lower(currency) into v_currency from public.places where id = p_place_id;
  if v_currency is null then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- MESITA-7123: a place whose last Commerce account is terminated has none to
  -- grant a line to; one that never had an account gets its first here.
  if internal.commerce_account_open_id(p_place_id) is null
     and exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
    return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
  end if;
  -- MESITA-7125: a grant is live at once, so it needs the guarantor too.
  if not internal.commerce_guarantor_ok(internal.commerce_account_open_id(p_place_id)) then
    return jsonb_build_object('ok', false, 'code', 'needs_guarantor');
  end if;
  -- MESITA-7712: the limit of the kind granted; the other kind's never moves.
  v_before := case p_kind when 'special' then public.place_special_limit(p_place_id, p_livemode) else public.place_credit_limit(p_place_id, p_livemode) end;
  -- A grant never moves the fee: it copies the newest signed line's terms,
  -- of its own kind.
  select l.fee_min_bps, l.fee_max_bps, l.fee_bps into v_fee
    from public.place_credit_lines_live(p_place_id, p_livemode, p_kind) l
   where l.fx_source in ('ecb', 'identity')
   order by l.signed_at desc, l.id desc
   limit 1;
  insert into public.place_credit_lines (place_id, livemode, kind, request_id, usd_cents, currency, fx_rate, fx_date,
                                         fx_source, local_cents, fee_min_bps, fee_max_bps, fee_bps,
                                         terms_version, text_sha256, status, signed_by, signed_by_email,
                                         signed_at, decided_by, decided_at, decision_note)
  values (p_place_id, p_livemode, p_kind, gen_random_uuid(), null, v_currency, null, null,
          'manual', p_local_cents, coalesce(v_fee.fee_min_bps, 500), coalesce(v_fee.fee_max_bps, 500),
          coalesce(v_fee.fee_bps, 500),
          'legacy-2026-12', (select sha256 from public.credit_terms where version = 'legacy-2026-12'),
          'approved', p_admin, p_admin_email, now(), p_admin, now(), v_note)
  returning id into v_id;
  return jsonb_build_object('ok', true, 'line_id', v_id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', case p_kind when 'special' then public.place_special_limit(p_place_id, p_livemode) else public.place_credit_limit(p_place_id, p_livemode) end);
end;
$function$;
revoke all on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text, text) from public, anon, authenticated;
grant execute on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text, text) to service_role;
comment on function public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text, text) is
  'MESITA-5409, MESITA-7712 (operator): grants capacity of the kind named (standard or special): an approved manual line of any amount in the place''s currency, live at once (fx_source manual, no US$, note required). It copies the fee terms of the newest signed line of that kind (500/500/500 with none) and never sets the place''s fee. The limits answered are that kind''s; the other kind''s never moves. Called by admin-credit-line-grant. Service role only.';

-- The form deployed callers use: it grants standard capacity.
create or replace function public.admin_grant_credit_line(p_place_id uuid, p_livemode boolean, p_local_cents bigint, p_note text, p_admin uuid, p_admin_email text)
 returns jsonb
 language sql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select public.admin_grant_credit_line(p_place_id, p_livemode, p_local_cents, p_note, p_admin, p_admin_email, 'standard');
$function$;

-- ── 6. Going live answers the line's own kind ──────────────────────────────

create or replace function public.place_credit_line_accept(p_line_id uuid, p_place_id uuid, p_livemode boolean, p_fx_rate numeric, p_fx_date date, p_fx_source text, p_local_cents bigint, p_terms_version text, p_by uuid, p_by_email text, p_ip text, p_user_agent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_line public.place_credit_lines;
  v_place_currency text;
  v_sha text;
  v_before bigint;
begin
  select * into v_line from public.place_credit_lines
   where id = p_line_id and place_id = p_place_id and livemode = p_livemode
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  -- A second click (another tab, a retry) answers the acceptance on record.
  if v_line.accepted_at is not null then
    return jsonb_build_object('ok', true, 'replay', true, 'line_id', v_line.id);
  end if;
  if v_line.commerce_account_id is distinct from internal.commerce_account_open_id(v_line.place_id) then
    return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
  end if;
  if v_line.status <> 'approved' or v_line.ended_at is not null then
    return jsonb_build_object('ok', false, 'code', 'not_approved',
                              'status', case when v_line.ended_at is not null then 'ended' else v_line.status end);
  end if;
  if v_line.fx_source not in ('ecb', 'identity') or p_fx_source is distinct from v_line.fx_source then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select lower(currency) into v_place_currency from public.places where id = v_line.place_id;
  if v_place_currency is distinct from v_line.currency then
    return jsonb_build_object('ok', false, 'code', 'currency_mismatch',
                              'line_currency', v_line.currency, 'place_currency', v_place_currency);
  end if;
  if not exists (select 1 from public.place_payment_accounts a
                  where a.place_id = v_line.place_id and a.charges_enabled and a.livemode = v_line.livemode) then
    return jsonb_build_object('ok', false, 'code', 'stripe_not_charging');
  end if;
  -- MESITA-7125: the text asks for a guarantor and none has signed it.
  if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then
    return jsonb_build_object('ok', false, 'code', 'needs_guarantor');
  end if;
  select sha256 into v_sha from public.credit_terms where version = p_terms_version;
  if v_sha is null or p_local_cents is null or p_local_cents <= 0 or p_fx_rate is null or p_fx_rate <= 0
     or p_fx_date is null or p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- MESITA-7712: the limit of the line's own kind; the other kind's never moves.
  v_before := case v_line.kind when 'special' then public.place_special_limit(v_line.place_id, v_line.livemode) else public.place_credit_limit(v_line.place_id, v_line.livemode) end;
  update public.place_credit_lines
     set fx_rate = p_fx_rate, fx_date = p_fx_date, fx_source = p_fx_source, local_cents = p_local_cents,
         terms_version = p_terms_version, text_sha256 = v_sha,
         accepted_at = now(), accepted_by = p_by, accepted_by_email = p_by_email,
         accepted_ip = left(p_ip, 100), accepted_user_agent = left(p_user_agent, 400)
   where id = v_line.id;
  return jsonb_build_object('ok', true, 'replay', false, 'line_id', v_line.id,
                            'limit_before_cents', v_before,
                            'limit_after_cents', case v_line.kind when 'special' then public.place_special_limit(v_line.place_id, v_line.livemode) else public.place_credit_limit(v_line.place_id, v_line.livemode) end);
end;
$function$;
comment on function public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text) is
  'MESITA-6751, MESITA-7407, MESITA-7712: puts an approved line live at the day''s rate, once Stripe takes payments. A standard line raises the balance limit, a special one the Special capacity; limit_before_cents and limit_after_cents are the line''s own kind''s. Asked by the server after the approval, on account.updated and on the Commerce page read, never by a click; accepted_by is the owner who sent the request.';

-- ── 7. The ledger links keep to the standard lines ─────────────────────────

create or replace function internal.wallet_entry_link_lines(p_entry public.wallet_entries)
 returns void
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_left bigint := abs(p_entry.amount_cents);
  v_take bigint;
  r record;
begin
  -- A gift moves credit between two guests; the place owes the same.
  if p_entry.kind in ('gift_out', 'gift_in', 'gift_back') then
    return;
  end if;
  -- MESITA-7123: the lines of the entry's own Commerce account.
  -- One entry at a time per place, and never while a buy reads the limit.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_entry.place_id::text, 0));
  if exists (select 1 from public.wallet_entry_lines k where k.entry_id = p_entry.id) then
    return;
  end if;

  -- MESITA-7712: every entry written today is credit a place sold to a guest,
  -- so it draws on and repays the standard lines only. Special capacity is
  -- never drawn on here; the sale that uses it links its own entries.
  if p_entry.amount_cents > 0 then
    -- Issuance: the oldest live line with room (MESITA-6751: accepted only).
    for r in
      select l.id,
             l.local_cents - coalesce((select sum(k.amount_cents) from public.wallet_entry_lines k where k.line_id = l.id), 0) as room_cents
        from public.place_credit_lines l
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.kind = 'standard'
         and l.status = 'approved'
         and l.accepted_at is not null
         and l.ended_at is null
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, greatest(r.room_cents, 0));
      if v_take > 0 then
        insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, v_take);
        v_left := v_left - v_take;
      end if;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, v_left);
    end if;
  else
    -- A spend or a reversal: the oldest line that is owed, ended or not.
    for r in
      select l.id, b.owed_cents
        from public.place_credit_lines l
        cross join lateral (select coalesce(sum(k.amount_cents), 0) as owed_cents
                              from public.wallet_entry_lines k where k.line_id = l.id) b
       where l.commerce_account_id = p_entry.commerce_account_id
         and l.livemode = p_entry.livemode
         and l.currency = p_entry.currency
         and l.kind = 'standard'
         and b.owed_cents > 0
       order by l.signed_at, l.id
    loop
      exit when v_left = 0;
      v_take := least(v_left, r.owed_cents);
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, r.id, -v_take);
      v_left := v_left - v_take;
    end loop;
    if v_left > 0 then
      insert into public.wallet_entry_lines (entry_id, line_id, amount_cents) values (p_entry.id, null, -v_left);
    end if;
  end if;
end;
$function$;
comment on function internal.wallet_entry_link_lines(public.wallet_entries) is
  'MESITA-5590, MESITA-7712: writes one ledger entry''s links (wallet_entry_lines) under the place''s lock (wallet_purchase_cap, the buy''s): credit added draws on the oldest live STANDARD line with room (signed_at, id), credit removed repays the oldest standard line that is owed, ended or not; the part no line can hold is a link with no line. A special line is never drawn on or repaid here. Gift entries write none; an entry that has links is left alone. Called by the trigger wallet_entries_link_lines and by the backfill.';

-- ── 8. Admin's list, by kind ───────────────────────────────────────────────

create or replace function public.admin_credit_lines(p_livemode boolean, p_kind text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  with lines as (
    select l.* from public.place_credit_lines l where l.livemode = p_livemode and l.kind = p_kind
  ),
  facts as (
    select p.id, lower(p.currency) as currency, p.created_at,
           pp.name as name,
           exists (select 1 from public.place_payment_accounts a
                    where a.place_id = p.id and a.charges_enabled and a.livemode = p_livemode) as stripe_charging,
           -- MESITA-7712: the limit of the kind listed.
           case p_kind when 'special' then public.place_special_limit(p.id, p_livemode) else public.place_credit_limit(p.id, p_livemode) end as limit_cents,
           greatest(public.wallet_place_outstanding(p.id, lower(p.currency), p_livemode)::bigint, 0) as outstanding_cents
      from public.places p
      left join public.places pp on pp.id = p.id
     where p.id in (select place_id from lines)
  ),
  -- MESITA-7123: the sales, refunds and disputes of the line's own Commerce
  -- account; the limit and the debt above are the place's open one.
  sales as (
    select w.commerce_account_id,
           coalesce(sum(w.amount_cents) filter (where w.paid_at >= now() - interval '30 days'
                                                and w.status in ('paid', 'partly_refunded', 'needs_review')), 0)::bigint as sales_30d_cents,
           count(*) filter (where w.status in ('refunded', 'partly_refunded') and w.paid_at >= now() - interval '90 days')::integer as refunds_90d,
           count(*) filter (where w.dispute_status is not null and w.disputed_at >= now() - interval '90 days')::integer as disputes_90d
      from public.wallet_purchases w
     where w.livemode = p_livemode and w.place_id in (select id from facts)
     group by w.commerce_account_id
  ),
  -- Each live line's use, once per place. The chain is the standard lines';
  -- nothing draws on Special capacity here, so a special line reads no use.
  chain as (
    select f.id as place_id, c.line_id, c.used_cents, c.remaining_cents
      from facts f
     cross join lateral public.place_credit_line_chain(f.id, p_livemode) c
  ),
  -- MESITA-5906: what the place owes that no live line holds (an ended
  -- line's balance beyond the live lines' room): outstanding less the live
  -- lines' use, so the live lines' used plus this equals outstanding.
  unlined as (
    select f.id as place_id,
           (case when p_kind = 'standard'
                 then greatest(f.outstanding_cents - coalesce((select sum(c.used_cents) from chain c where c.place_id = f.id), 0), 0)
                 else 0 end)::bigint as cents
      from facts f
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
        'disputes_90d', coalesce(s.disputes_90d, 0),
        'questionnaire', l.questionnaire)
        || jsonb_build_object(
        'kind', l.kind,
        'decided_by_email', coalesce(du.email::text, case when l.fx_source = 'manual' then l.signed_by_email end),
        'ended_by_email', eu.email::text,
        'accepted_at', l.accepted_at, 'raises_from_usd_cents', l.raises_from_usd_cents,
        'accepted_by_email', l.accepted_by_email,
        'used_cents', c.used_cents, 'remaining_cents', c.remaining_cents,
        'unlined_cents', u.cents,
        'commerce_account_number', ca.number, 'commerce_account_status', ca.status,
        'guarantors', internal.commerce_guarantors_evidence(ca.id))
      order by (l.status = 'pending') desc, l.signed_at desc, l.id)
      from lines l
      join facts pl on pl.id = l.place_id
      join public.commerce_accounts ca on ca.id = l.commerce_account_id
      left join sales s on s.commerce_account_id = l.commerce_account_id
      left join chain c on c.line_id = l.id
      left join unlined u on u.place_id = l.place_id
      left join auth.users du on du.id = l.decided_by
      left join auth.users eu on eu.id = l.ended_by), '[]'::jsonb));
$function$;
revoke all on function public.admin_credit_lines(boolean, text) from public, anon, authenticated;
grant execute on function public.admin_credit_lines(boolean, text) to service_role;
comment on function public.admin_credit_lines(boolean, text) is
  'MESITA-5409, MESITA-7712 (operator): every line of one kind (standard or special) in one livemode, pending first, each with its kind and its place''s risk signals (account age, Stripe charging, the limit of that kind, outstanding, 30-day voucher sales, 90-day refunds and disputes), its questionnaire answers, who decided and who ended it, and for a live standard line its used_cents and remaining_cents from place_credit_line_chain (null on a line that is not live, and on every special line: nothing draws on Special capacity here), unlined_cents (0 in the special list) and the guarantors. Read by admin-credit-lines-list. Service role only.';

-- The form deployed callers use: the standard list, as before plus each row's kind.
create or replace function public.admin_credit_lines(p_livemode boolean)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select public.admin_credit_lines(p_livemode, 'standard');
$function$;

-- ── 9. The summed check ────────────────────────────────────────────────────

-- wallet_open_purchase as it stands (20270207170000), three lines moved: a
-- variable, its read, and one more condition on the place_cap refusal. A
-- standard sale is refused, as today, when what the place owes plus this
-- basket passes its balance limit; and now also when it passes the balance
-- limit plus the Special capacity. With no live special line the second
-- condition is the first one's, so nothing that passed is refused and nothing
-- that was refused passes. The code is place_cap either way.
create or replace function public.wallet_open_purchase(p_lead jsonb, p_followers jsonb, p_limit_cents bigint)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid := (p_lead ->> 'place_id')::uuid;
  v_consumer uuid := (p_lead ->> 'consumer_id')::uuid;
  v_livemode boolean := (p_lead ->> 'livemode')::boolean;
  v_rows jsonb := jsonb_build_array(p_lead) || coalesce(p_followers, '[]'::jsonb);
  v_units text[];
  v_twin uuid;
  v_credit bigint;
  v_outstanding bigint;
  v_account uuid;
  v_limit bigint;
  v_total bigint;
  v_lead uuid;
  -- Nested so the cast only ever runs on digits (AND promises no order).
  v_window smallint := case
    when (p_lead ->> 'pay_window_minutes') ~ '^[0-9]{1,3}$' then
      case when (p_lead ->> 'pay_window_minutes')::integer between 5 and 120
           then (p_lead ->> 'pay_window_minutes')::smallint end
  end;
  r jsonb;
begin
  -- One buy at a time per place: the checks and the rows below cannot
  -- interleave with another buy's.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || v_place::text, 0));
  -- MESITA-7123: the twin, the limit and the signature below are the open
  -- Commerce account's.
  v_account := internal.commerce_account_open_id(v_place);
  -- The same request again: the caller resumes its own row.
  if exists (select 1 from public.wallet_purchases
              where consumer_id = v_consumer and request_id = (p_lead ->> 'request_id')::uuid) then
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end if;
  -- MESITA-5848: one open purchase per guest, place and units. The newest
  -- open twin answers; the caller resumes it.
  select array_agg(x ->> 'voucher' order by x ->> 'voucher' collate "C") into v_units
    from jsonb_array_elements(v_rows) x;
  select l.id into v_twin
    from public.wallet_purchases l
   where l.consumer_id = v_consumer
     and l.commerce_account_id = v_account
     and l.livemode = v_livemode
     and l.basket_lead_id is null
     and exists (select 1 from public.wallet_purchases o
                  where (o.id = l.id or o.basket_lead_id = l.id)
                    and (o.status in ('opening', 'open')
                         -- MESITA-5906: under review and never paid blocks
                         -- for 24 hours from the purchase, then no more.
                         or (o.status = 'needs_review' and o.paid_at is null
                             and o.created_at > now() - interval '24 hours')))
     and (select array_agg(u.voucher order by u.voucher collate "C") from public.wallet_purchases u
           where u.id = l.id or u.basket_lead_id = l.id) = v_units
   order by l.created_at desc, l.id desc
   limit 1;
  if v_twin is not null then
    return jsonb_build_object('ok', false, 'code', 'duplicate', 'purchase_id', v_twin, 'twin', true);
  end if;
  -- MESITA-5409: the limit is read here, inside the lock, so a buy that read
  -- a limit before an End cannot pass after it. The caller's value is a
  -- hint that can only lower it.
  v_limit := public.place_credit_limit(v_place, v_livemode);
  -- MESITA-7712: the summed check. Standard and Special capacity together
  -- cap everything the place owes its guests. With no live special line this
  -- is the standard limit, so it refuses nothing the line below does not.
  v_total := v_limit + public.place_special_limit(v_place, v_livemode);
  if p_limit_cents is not null then v_limit := least(v_limit, p_limit_cents); end if;
  select coalesce(sum((x ->> 'amount_cents')::bigint + coalesce((x ->> 'bonus_cents')::bigint, 0)), 0)
    into v_credit
    from jsonb_array_elements(v_rows) x;
  v_outstanding := public.wallet_place_outstanding(v_place, p_lead ->> 'currency', v_livemode);
  -- MESITA-7108: a new owner has not signed the Commerce account yet, so the
  -- place sells no credit (vouchers and bids both open here). Its lines, its
  -- switches and the credit guests hold stay as they are.
  if internal.place_closing(v_place) or exists (select 1 from public.loyalty_cards_contracts c
              where c.commerce_account_id = v_account and c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id))) then
    v_limit := 0;
  end if;
  if v_limit is null or v_outstanding + v_credit > v_limit or v_outstanding + v_credit > v_total then
    return jsonb_build_object('ok', false, 'code', 'place_cap');
  end if;
  -- MESITA-7247: and the guest's own limit here, under the same lock.
  declare
    g record;
  begin
    select * into g from public.guest_credit_room(v_consumer, v_place, p_lead ->> 'currency', v_livemode);
    if g.limit_cents is null or g.held_cents + v_credit > g.limit_cents then
      return jsonb_build_object('ok', false, 'code', 'guest_cap', 'held_cents', g.held_cents, 'limit_cents', g.limit_cents);
    end if;
  end;
  begin
    insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                         stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                         request_id, pay_source, pay_with, origin, pay_window_minutes)
    values ((p_lead ->> 'consumer_id')::uuid, v_place, (p_lead ->> 'amount_cents')::integer, p_lead ->> 'currency',
            'opening', v_livemode, p_lead ->> 'stripe_account_id', p_lead ->> 'voucher',
            (p_lead ->> 'bonus_cents')::integer, (p_lead ->> 'application_fee_cents')::integer,
            (p_lead ->> 'request_id')::uuid, coalesce(p_lead ->> 'pay_source', 'card'), p_lead ->> 'pay_with',
            p_lead ->> 'origin', v_window)
    returning id into v_lead;
    for r in select x from jsonb_array_elements(coalesce(p_followers, '[]'::jsonb)) x loop
      insert into public.wallet_purchases (consumer_id, place_id, amount_cents, currency, status, livemode,
                                           stripe_account_id, voucher, bonus_cents, application_fee_cents,
                                           basket_lead_id, pay_source, pay_with, origin, pay_window_minutes)
      values ((r ->> 'consumer_id')::uuid, v_place, (r ->> 'amount_cents')::integer, r ->> 'currency',
              'opening', (r ->> 'livemode')::boolean, r ->> 'stripe_account_id', r ->> 'voucher',
              (r ->> 'bonus_cents')::integer, (r ->> 'application_fee_cents')::integer,
              v_lead, coalesce(r ->> 'pay_source', 'card'), r ->> 'pay_with', p_lead ->> 'origin', v_window);
    end loop;
  exception when unique_violation then
    -- All or nothing: the block's rows are rolled back. It is the request_id
    -- of a buy already open: the caller resumes its own row.
    return jsonb_build_object('ok', false, 'code', 'duplicate');
  end;
  return jsonb_build_object('ok', true, 'purchase_id', v_lead);
end;
$function$;
