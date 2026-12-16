-- MESITA-7130: an unpaid Commerce account goes to an agency or a lawyer. Dark
-- behind the `commerce_terminate` flag: every function here refuses while it
-- is off.
--
--   commerce_collection_events  who sent an account to collection, to whom,
--                               who took it back, and who downloaded its case
--                               file. Append-only.
--   commerce_account_notices    what the owner and the guarantor were told,
--                               when, how and by whom. Append-only.
--   commerce_collection_move    payment_due to in_collection, and back. A
--                               person's act with a note; no timer anywhere.
--   commerce_account_notice_add a notice staff gave by hand.
--   commerce_collection_state   both lists, as Admin reads them.
--   commerce_case_file          what the case file says, and its download in
--                               the log. Totals and a number of guests: never
--                               a guest, an amount per guest, a Stripe id or
--                               a bank reference.
--   commerce_guarantor_account  the ended account this signed-in person
--                               answers for, or null.
--
-- Also here: Terminate tells the signed guarantor too (guarantor_debt), and
-- writes what it told the owner and the guarantor in the notices log.
--
-- Not here, because nobody decided it: a partial payment, a deadline, an
-- automatic move.
--
-- EF-only: RLS on, no policy, client roles hold nothing. Additive.
-- Rollback: drop the functions and the two tables (empty while the flag never
--           was on); take guarantor_debt out of consumer_notifications_kind_check;
--           re-run commerce_account_terminate of 20270202200000.

-- ── 1. The history ─────────────────────────────────────────────────────────

create table public.commerce_collection_events (
  id uuid primary key default gen_random_uuid(),
  commerce_account_id uuid not null references public.commerce_accounts (id) on delete restrict,
  kind text not null check (kind in ('sent', 'taken_back', 'case_file')),
  agency text check (length(agency) between 1 and 200),
  note text check (length(note) between 1 and 1000),
  -- Plain on purpose: the record outlives the person's account.
  by_id uuid not null,
  by_email text,
  created_at timestamptz not null default now(),
  constraint commerce_collection_events_shape check (
    (agency is not null) = (kind = 'sent') and (note is null) = (kind = 'case_file'))
);
create index commerce_collection_events_account_idx on public.commerce_collection_events (commerce_account_id, created_at);
comment on table public.commerce_collection_events is
  'MESITA-7130: an ended Commerce account''s collection history: sent to an agency or law firm, taken back, case file downloaded. Append-only, written by commerce_collection_move and commerce_case_file. EF-only.';

create table public.commerce_account_notices (
  id uuid primary key default gen_random_uuid(),
  commerce_account_id uuid not null references public.commerce_accounts (id) on delete restrict,
  sent_to text not null check (sent_to in ('owner', 'guarantor')),
  how text not null check (how in ('in_app', 'phone', 'email', 'letter')),
  sent_on date not null,
  note text check (length(note) between 1 and 1000),
  by_id uuid,
  by_email text,
  created_at timestamptz not null default now(),
  -- Mesita's own has no person behind it; one given by hand names who gave it.
  constraint commerce_account_notices_shape check (
    case when how = 'in_app' then num_nonnulls(by_id, by_email, note) = 0 else num_nulls(by_id, note) = 0 end)
);
create index commerce_account_notices_account_idx on public.commerce_account_notices (commerce_account_id, created_at);
comment on table public.commerce_account_notices is
  'MESITA-7130: each time the owner or the guarantor of an ended Commerce account was told: in_app by Mesita when it ended, or by hand (phone, email, letter), recorded by staff. Says it was sent, never that it was read. Append-only. EF-only.';

create or replace function internal.commerce_collection_append_only()
 returns trigger
 language plpgsql
 set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  raise exception '% is append-only', tg_table_name using errcode = 'check_violation';
end;
$function$;
revoke all on function internal.commerce_collection_append_only() from public, anon, authenticated;

do $tables$
declare
  t text;
begin
  foreach t in array array['commerce_collection_events', 'commerce_account_notices'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on table public.%I to service_role', t);
    execute format('create trigger %I before update on public.%I for each row execute function internal.commerce_collection_append_only()', t || '_append_only', t);
    execute format('create trigger %I before delete on public.%I for each row execute function internal.signed_agreements_refuse_delete()', t || '_refuse_delete', t);
    execute format('create trigger %I before truncate on public.%I for each statement execute function internal.signed_agreements_refuse_delete()', t || '_refuse_truncate', t);
  end loop;
end
$tables$;

-- ── 2. Who answers for an ended account ────────────────────────────────────

-- The guarantor beside the owner's signature that Terminate ended. No row
-- while the account is open, or when nobody signed for it.
create or replace function internal.commerce_account_guarantor(p_commerce_account_id uuid)
 returns setof public.commerce_guarantors
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select g.*
    from public.commerce_guarantors g
    join public.loyalty_cards_contracts c on c.id = g.contract_id
    join public.commerce_accounts a on a.id = g.commerce_account_id
   where g.commerce_account_id = p_commerce_account_id and g.signed_at is not null
     and a.terminated_at is not null and c.end_reason = 'commerce_account_terminated'
   order by g.signed_at desc limit 1;
$function$;
revoke all on function internal.commerce_account_guarantor(uuid) from public, anon, authenticated;

create or replace function internal.commerce_terminate_on()
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce((select (c.feature_flags -> 'commerce_terminate') = 'true'::jsonb from public.app_config c where c.id = 1), false);
$function$;
revoke all on function internal.commerce_terminate_on() from public, anon, authenticated;

create or replace function public.commerce_guarantor_account(p_consumer_id uuid, p_commerce_account_id uuid, p_token_hash text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select jsonb_build_object('commerce_account_id', a.id, 'place_id', a.place_id,
           'place_name', coalesce(nullif(nullif(btrim(p.name), ''), '(unnamed)'), 'Mesita'),
           'status', a.status, 'owed_cents', a.owed_cents, 'currency', a.owed_currency,
           'terminated_at', a.terminated_at, 'signed_at', g.signed_at)
    from public.commerce_guarantors k
    join lateral internal.commerce_account_guarantor(k.commerce_account_id) g on g.id = k.id
    join public.commerce_accounts a on a.id = k.commerce_account_id
    join public.places p on p.id = a.place_id
   where internal.commerce_terminate_on() and p_consumer_id is not null
     and k.consumer_id = p_consumer_id
     and (k.commerce_account_id = p_commerce_account_id or k.token_hash = p_token_hash)
   limit 1;
$function$;
comment on function public.commerce_guarantor_account(uuid, uuid, text) is
  'MESITA-7130: the ended Commerce account this person signed for, by its id or by the hash of their own link. Null for anyone else, for an open account, and while the flag is off. The one check behind consumer-guarantor-debt-get and -start.';

-- ── 3. To collection, and back ─────────────────────────────────────────────

create or replace function public.commerce_collection_move(
  p_place_id uuid, p_commerce_account_id uuid, p_action text, p_agency text, p_note text, p_by uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  v_agency text := nullif(btrim(coalesce(p_agency, '')), '');
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_from text := case p_action when 'send' then 'payment_due' when 'take_back' then 'in_collection' end;
  v_to text := case p_action when 'send' then 'in_collection' when 'take_back' then 'payment_due' end;
begin
  if not internal.commerce_terminate_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  if p_place_id is null or p_commerce_account_id is null or p_by is null or v_from is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_action = 'send' and (v_agency is null or length(v_agency) > 200) then
    return jsonb_build_object('ok', false, 'code', 'agency_required');
  end if;
  if v_note is null or length(v_note) > 1000 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  -- The place's money lock: a payment that lands at this moment comes first
  -- or after, never in between.
  perform pg_advisory_xact_lock(hashtextextended('wallet_purchase_cap:' || p_place_id::text, 0));
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status <> v_from then
    return jsonb_build_object('ok', false, 'code', case p_action when 'send' then 'not_payment_due' else 'not_in_collection' end, 'status', a.status);
  end if;
  update public.commerce_accounts set status = v_to where id = a.id;
  insert into public.commerce_collection_events (commerce_account_id, kind, agency, note, by_id, by_email)
  values (a.id, case p_action when 'send' then 'sent' else 'taken_back' end,
          case when p_action = 'send' then v_agency end, v_note, p_by, (select u.email from auth.users u where u.id = p_by));
  raise log '[commerce-collection] %', jsonb_build_object('commerce_account_id', a.id, 'status', v_to, 'by', p_by);
  return jsonb_build_object('ok', true, 'status', v_to);
end;
$function$;
comment on function public.commerce_collection_move(uuid, uuid, text, text, text, uuid) is
  'MESITA-7130: send (payment_due to in_collection, with the agency''s name) or take_back (in_collection to payment_due). A note either way. Codes: not_available (the flag), bad_request, agency_required, note_required, no_account, not_payment_due, not_in_collection. Caller: admin-commerce-collection, super admins.';

create or replace function public.commerce_account_notice_add(
  p_place_id uuid, p_commerce_account_id uuid, p_sent_to text, p_how text, p_sent_on date, p_note text, p_by uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not internal.commerce_terminate_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  if p_by is null or coalesce(p_sent_to, '') not in ('owner', 'guarantor') or coalesce(p_how, '') not in ('phone', 'email', 'letter') then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  if p_sent_on is null or p_sent_on > current_date then
    return jsonb_build_object('ok', false, 'code', 'bad_date');
  end if;
  if v_note is null or length(v_note) > 1000 then
    return jsonb_build_object('ok', false, 'code', 'note_required');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  if p_sent_to = 'guarantor' and not exists (select 1 from internal.commerce_account_guarantor(a.id)) then
    return jsonb_build_object('ok', false, 'code', 'no_guarantor');
  end if;
  insert into public.commerce_account_notices (commerce_account_id, sent_to, how, sent_on, note, by_id, by_email)
  values (a.id, p_sent_to, p_how, p_sent_on, v_note, p_by, (select u.email from auth.users u where u.id = p_by));
  return jsonb_build_object('ok', true);
end;
$function$;
comment on function public.commerce_account_notice_add(uuid, uuid, text, text, date, text, uuid) is
  'MESITA-7130: records a notice staff gave the owner or the guarantor by phone, email or letter. Sends nothing. Codes: not_available, bad_request, bad_date, note_required, no_account, not_ended, no_guarantor.';

create or replace function public.commerce_collection_state(p_place_id uuid, p_commerce_account_id uuid)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
begin
  if not internal.commerce_terminate_on() then
    return jsonb_build_object('ok', false, 'code', 'not_available');
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id and place_id = p_place_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_account');
  end if;
  if a.status = 'open' then
    return jsonb_build_object('ok', false, 'code', 'not_ended');
  end if;
  return jsonb_build_object('ok', true, 'status', a.status,
    'has_guarantor', exists (select 1 from internal.commerce_account_guarantor(a.id)),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'agency', e.agency, 'note', e.note,
                                                            'by_email', e.by_email, 'at', e.created_at) order by e.created_at, e.id), '[]'::jsonb)
                 from public.commerce_collection_events e where e.commerce_account_id = a.id),
    'notices', (select coalesce(jsonb_agg(jsonb_build_object('sent_to', n.sent_to, 'how', n.how, 'sent_on', n.sent_on, 'note', n.note,
                                                             'by_email', n.by_email, 'at', n.created_at) order by n.sent_on, n.created_at, n.id), '[]'::jsonb)
                  from public.commerce_account_notices n where n.commerce_account_id = a.id));
end;
$function$;
comment on function public.commerce_collection_state(uuid, uuid) is
  'MESITA-7130: an ended account''s collection history, case file downloads included, and its notices. Codes: not_available, no_account, not_ended.';

-- ── 4. The case file ───────────────────────────────────────────────────────

-- Every field is named here, one by one: a column added to a table later is
-- not in the file until someone adds it on purpose.
create or replace function public.commerce_case_file(p_place_id uuid, p_commerce_account_id uuid, p_by uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  a public.commerce_accounts;
  s jsonb;
  c public.loyalty_cards_contracts;
  v_company jsonb;
  v_debt jsonb;
begin
  if p_by is null then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  s := public.commerce_collection_state(p_place_id, p_commerce_account_id);
  if (s ->> 'ok') is distinct from 'true' then
    return s;
  end if;
  select * into a from public.commerce_accounts where id = p_commerce_account_id;

  -- The signature that stood when the account ended, else its last one.
  select * into c from public.loyalty_cards_contracts x
   where x.commerce_account_id = a.id
   order by (x.end_reason = 'commerce_account_terminated') desc nulls last, x.signed_at desc limit 1;

  -- The company as the owner wrote it in the newest credit request that says it.
  select jsonb_object_agg(q.item ->> 'key', coalesce(q.item ->> 'display', q.item ->> 'value')) || jsonb_build_object('given_at', l.created_at)
    into v_company
    from (select x.id, x.questionnaire, x.created_at from public.place_credit_lines x
           where x.commerce_account_id = a.id and jsonb_typeof(x.questionnaire) = 'array'
             and x.questionnaire @> '[{"key": "legal_name"}]'
           order by x.created_at desc limit 1) l
    cross join lateral jsonb_array_elements(l.questionnaire) as q(item)
   where q.item ->> 'key' in ('legal_name', 'tax_id', 'signer', 'contact_phone')
   group by l.created_at;

  -- How the debt adds up, over every guest at once. What the sums leave out
  -- (a guest below zero, a gift whose sender is gone) is the last line.
  select jsonb_build_object(
           'bought_cents', coalesce(sum(e.amount_cents) filter (where e.kind in ('prepay', 'voucher')), 0),
           'bonus_cents', coalesce(sum(e.amount_cents) filter (where e.kind in ('bonus', 'cashback')), 0),
           'used_cents', coalesce(sum(e.amount_cents) filter (where e.kind in ('spend', 'refund')), 0),
           'reversed_cents', coalesce(sum(e.amount_cents) filter (where e.kind = 'reversal'), 0),
           'other_cents', a.owed_cents - coalesce(sum(e.amount_cents) filter (where e.kind in ('prepay', 'voucher', 'bonus', 'cashback', 'spend', 'refund', 'reversal')), 0))
    into v_debt
    from public.wallet_entries e
   where e.commerce_account_id = a.id and e.currency = a.owed_currency and e.livemode = a.livemode;

  insert into public.commerce_collection_events (commerce_account_id, kind, by_id, by_email)
  values (a.id, 'case_file', p_by, (select u.email from auth.users u where u.id = p_by));
  raise log '[commerce-collection] %', jsonb_build_object('commerce_account_id', a.id, 'case_file', true, 'by', p_by);

  return jsonb_build_object(
    'ok', true,
    'made_at', now(),
    'place', (select jsonb_build_object('name', nullif(nullif(btrim(p.name), ''), '(unnamed)'), 'address', p.address) from public.places p where p.id = a.place_id),
    'account', jsonb_build_object(
      'number', a.number, 'status', a.status, 'opened_at', a.opened_at, 'terminated_at', a.terminated_at,
      'terminated_role', a.terminated_role, 'terminated_by_email', (select u.email from auth.users u where u.id = a.terminated_by),
      'settled_at', a.settled_at, 'test_mode', not a.livemode),
    'company', v_company,
    'contract', case when c.id is not null then jsonb_build_object(
      'terms_version', c.terms_version, 'text_sha256', c.text_sha256,
      'text', (select t.text from public.credit_account_terms t where t.version = c.terms_version and t.sha256 = c.text_sha256),
      'email', c.signed_by_email, 'role', c.signer_role, 'signed_at', c.signed_at, 'ip', c.ip, 'user_agent', c.user_agent) end,
    'guarantor', (select jsonb_build_object(
        'legal_name', g.legal_name, 'phone', g.phone, 'email', g.email, 'terms_version', g.terms_version,
        'text_sha256', g.text_sha256, 'signed_at', g.signed_at, 'ip', g.ip, 'user_agent', g.user_agent)
       from internal.commerce_account_guarantor(a.id) g),
    'debt', v_debt || jsonb_build_object(
      'owed_cents', a.owed_cents, 'currency', a.owed_currency,
      'guests', (select count(*) from public.commerce_refunds r where r.commerce_account_id = a.id and r.amount_cents > 0),
      'late_cents', (select k.late_cents from public.commerce_debt_config k where k.currency = a.owed_currency),
      'fee_cents', case when a.status in ('payment_due', 'in_collection')
                        then internal.commerce_debt_quote(a.owed_cents, a.owed_currency, 0) -> 'fee_cents' end),
    'notices', s -> 'notices',
    'payments', (select coalesce(jsonb_agg(jsonb_build_object(
        'paid_by', x.paid_by, 'status', x.status, 'debt_cents', x.debt_cents, 'fee_cents', x.fee_cents, 'late_cents', x.late_cents,
        'total_cents', x.total_cents, 'refunded_cents', x.refunded_cents, 'dispute_status', x.dispute_status, 'started_at', x.created_at,
        'paid_at', x.paid_at, 'settled_at', x.settled_at) order by x.created_at, x.id), '[]'::jsonb)
       from public.commerce_debt_payments x where x.commerce_account_id = a.id),
    'collection', (select coalesce(jsonb_agg(i.e order by i.n), '[]'::jsonb)
                     from jsonb_array_elements(s -> 'events') with ordinality as i(e, n) where i.e ->> 'kind' <> 'case_file'));
end;
$function$;
comment on function public.commerce_case_file(uuid, uuid, uuid) is
  'MESITA-7130: everything the case file of an ended Commerce account says, and the download itself in commerce_collection_events. Guests are a number and totals only. Codes: bad_request, and commerce_collection_state''s. Caller: admin-commerce-case-file, super admins.';

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.commerce_guarantor_account(uuid, uuid, text)'::regprocedure,
    'public.commerce_collection_move(uuid, uuid, text, text, text, uuid)'::regprocedure,
    'public.commerce_account_notice_add(uuid, uuid, text, text, date, text, uuid)'::regprocedure,
    'public.commerce_collection_state(uuid, uuid)'::regprocedure,
    'public.commerce_case_file(uuid, uuid, uuid)'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$grants$;

-- ── 5. Terminate tells the guarantor, and writes down who was told ─────────

-- The list as it stands plus one, so a kind another migration added stays.
do $kinds$
declare
  v_def text := (select pg_get_constraintdef(oid) from pg_constraint
                  where conrelid = 'public.consumer_notifications'::regclass and conname = 'consumer_notifications_kind_check');
begin
  if v_def not like '%''commerce_ended''::text%' then
    raise exception 'MESITA-7130: consumer_notifications_kind_check no longer reads the known way';
  end if;
  alter table public.consumer_notifications drop constraint consumer_notifications_kind_check;
  execute 'alter table public.consumer_notifications add constraint consumer_notifications_kind_check '
    || replace(v_def, '''commerce_ended''::text', '''commerce_ended''::text, ''guarantor_debt''::text');
end
$kinds$;

-- Patched in place, so a migration that lands beside this one is never undone.
do $patch$
declare
  r record;
  v_def text := pg_get_functiondef('public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text)'::regprocedure);
begin
  for r in
    select * from (values
      (E'                 and m.consumer_id <> p_by) t\n',
       E'                 and m.consumer_id <> p_by\n'
       || E'              union all\n'
       || E'              -- MESITA-7130: who signed to answer for it, when there is a debt.\n'
       || E'              select g.consumer_id, ''guarantor_debt'', a.id::text || '':'' || g.consumer_id::text, a.owed_cents\n'
       || E'                from internal.commerce_account_guarantor(a.id) g\n'
       || E'               where v_owed > 0 and g.consumer_id <> p_by) t\n'),
      (E'      into v_notices from told;\n',
       E'      into v_notices from told;\n'
       || E'    -- MESITA-7130: the notices log of the case file.\n'
       || E'    insert into public.commerce_account_notices (commerce_account_id, sent_to, how, sent_on)\n'
       || E'    select a.id, case n ->> ''kind'' when ''guarantor_debt'' then ''guarantor'' else ''owner'' end, ''in_app'', v_now::date\n'
       || E'      from jsonb_array_elements(v_notices) n\n'
       || E'     where n ->> ''kind'' = ''guarantor_debt''\n'
       || E'        or (n ->> ''kind'' = ''commerce_ended'' and (n ->> ''consumer_id'')::uuid = internal.place_owner(p_place_id));\n')
    ) as t (v_old, v_new)
  loop
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7130: commerce_account_terminate no longer reads the known way';
    end if;
    v_def := replace(v_def, r.v_old, r.v_new);
  end loop;
  execute v_def;
end
$patch$;
