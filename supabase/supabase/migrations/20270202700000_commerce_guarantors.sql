-- MESITA-7125: a guarantor signs the Credit Account with the company.
--
-- Nothing changes for a place today. The requirement travels with the text:
-- credit_account_terms.requires_guarantor is false on every stored version,
-- and this migration stores no new version. Publishing the lawyer's text
-- (MESITA-3274) later is one insert with requires_guarantor true.
--
--   commerce_guarantors  one row per owner's signature (contract_id). It is
--                        the link while signed_at is null, and the signature,
--                        never edited or deleted, once it is set. Because it
--                        hangs from the owner's signature, a new Commerce
--                        account, a new text version and a new owner each need
--                        a guarantor again, with no rule of their own.
--
-- While the newest text requires a guarantor, no credit line is approved,
-- granted or accepted without one who signed that same text (needs_guarantor,
-- in the three doors and again in a trigger). And an owner's signature of a
-- text that requires a guarantor sells no new credit until the guarantor signs
-- too: the same pause a new owner's missing signature makes (MESITA-7108).
--
-- The six functions below are patched in place (pg_get_functiondef), not
-- rewritten, so a migration that lands beside this one is never undone.
--
-- EF-only: RLS on, no policy, client roles hold nothing. Additive.

-- ── 1. The text says whether it needs a guarantor ──────────────────────────

alter table public.credit_account_terms
  add column requires_guarantor boolean not null default false;
comment on column public.credit_account_terms.requires_guarantor is
  'MESITA-7125: a guarantor must sign this version with the owner before a credit line goes live. Set when the version is stored, never after.';

-- ── 2. The guarantor ───────────────────────────────────────────────────────

create table public.commerce_guarantors (
  id uuid primary key default gen_random_uuid(),
  commerce_account_id uuid not null references public.commerce_accounts (id) on delete restrict,
  place_id uuid not null references public.places (id) on delete restrict,
  contract_id uuid not null unique references public.loyalty_cards_contracts (id) on delete restrict,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  invited_by uuid not null,
  invited_by_name text check (length(invited_by_name) between 1 and 200),
  invited_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  -- No foreign key, as loyalty_cards_contracts.signed_by: the signature
  -- outlives the person's Mesita account.
  consumer_id uuid,
  legal_name text check (length(legal_name) between 3 and 200),
  phone text check (phone ~ '^\+[0-9]{6,15}$'),
  email text check (length(email) between 3 and 254),
  terms_version text,
  text_sha256 text check (text_sha256 ~ '^[0-9a-f]{64}$'),
  signed_at timestamptz,
  ip text check (length(ip) <= 100),
  user_agent text check (length(user_agent) <= 400),
  constraint commerce_guarantors_signature_whole check (
    case when signed_at is null
      then num_nonnulls(consumer_id, legal_name, phone, email, terms_version, text_sha256, ip, user_agent) = 0
      else num_nulls(consumer_id, legal_name, phone, terms_version, text_sha256) = 0
    end)
);
create index commerce_guarantors_account_idx on public.commerce_guarantors (commerce_account_id);
create index commerce_guarantors_place_idx on public.commerce_guarantors (place_id);
alter table public.commerce_guarantors enable row level security;
revoke all on table public.commerce_guarantors from public, anon, authenticated, service_role;
grant select on table public.commerce_guarantors to service_role;

comment on table public.commerce_guarantors is
  'MESITA-7125: the person who answers with the company for a Commerce account, one per owner''s signature. A link until signed_at is set, then a signed legal record. Never a government ID number or photo. Written only by commerce_guarantor_invite and commerce_guarantor_sign. EF-only.';
comment on column public.commerce_guarantors.contract_id is
  'The owner''s signature this one stands beside. It counts only while that signature is the live one.';
comment on column public.commerce_guarantors.token_hash is
  'SHA-256 of the link''s 32 random bytes; the key itself is never stored. A new link replaces it until the guarantor signs.';
comment on column public.commerce_guarantors.phone is
  'The phone this person proved with a code, read from their sign-in when they signed, never typed.';

create or replace function internal.commerce_guarantors_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_contract public.loyalty_cards_contracts;
begin
  if tg_op = 'INSERT' and new.signed_at is not null then
    raise exception 'commerce_guarantors: a row starts as a link, never as a signature' using errcode = 'check_violation';
  end if;
  if tg_op = 'UPDATE' then
    if old.signed_at is not null then
      raise exception 'commerce_guarantors is append-only: a signature is never edited' using errcode = 'check_violation';
    end if;
    if (new.id, new.commerce_account_id, new.place_id, new.contract_id, new.created_at)
       is distinct from (old.id, old.commerce_account_id, old.place_id, old.contract_id, old.created_at) then
      raise exception 'commerce_guarantors: a link never moves to another account or signature' using errcode = 'check_violation';
    end if;
  end if;
  select * into v_contract from public.loyalty_cards_contracts where id = new.contract_id;
  if (new.commerce_account_id, new.place_id) is distinct from (v_contract.commerce_account_id, v_contract.place_id) then
    raise exception 'commerce_guarantors: the account is the owner''s signature''s' using errcode = 'check_violation';
  end if;
  if new.signed_at is not null
     and (new.terms_version, new.text_sha256) is distinct from (v_contract.terms_version, v_contract.text_sha256) then
    raise exception 'commerce_guarantors: the guarantor signs the text the owner signed' using errcode = 'check_violation';
  end if;
  return new;
end;
$function$;
revoke all on function internal.commerce_guarantors_guard() from public, anon, authenticated;
create trigger commerce_guarantors_guard before insert or update on public.commerce_guarantors
  for each row execute function internal.commerce_guarantors_guard();
create trigger commerce_guarantors_refuse_delete before delete on public.commerce_guarantors
  for each row execute function internal.signed_agreements_refuse_delete();
create trigger commerce_guarantors_refuse_truncate before truncate on public.commerce_guarantors
  for each statement execute function internal.signed_agreements_refuse_delete();

-- ── 3. The rule ────────────────────────────────────────────────────────────

-- The owner's signature a guarantor can stand beside: the open account's live
-- one, by the place's current owner, under the newest text. No row otherwise.
create or replace function internal.commerce_account_contract(p_commerce_account_id uuid)
 returns setof public.loyalty_cards_contracts
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select c.*
    from public.loyalty_cards_contracts c
    join public.commerce_accounts a on a.id = c.commerce_account_id and a.status = 'open'
    join (select version, sha256 from public.credit_account_terms order by seq desc limit 1) t
      on t.version = c.terms_version and t.sha256 = c.text_sha256
   where c.commerce_account_id = p_commerce_account_id and c.ended_at is null and c.owner_current;
$function$;
revoke all on function internal.commerce_account_contract(uuid) from public, anon, authenticated;

-- May a credit line of this account go live? True while the newest text asks
-- for no guarantor.
create or replace function internal.commerce_guarantor_ok(p_commerce_account_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select not coalesce((select requires_guarantor from public.credit_account_terms order by seq desc limit 1), false)
      or exists (select 1
                   from internal.commerce_account_contract(p_commerce_account_id) c
                   join public.commerce_guarantors g on g.contract_id = c.id
                  where g.signed_at is not null);
$function$;
revoke all on function internal.commerce_guarantor_ok(uuid) from public, anon, authenticated;

-- Does this owner's signature still wait for its guarantor? False for every
-- text that asks for none.
create or replace function internal.commerce_guarantor_missing(p_contract_id uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select exists (select 1
                   from public.loyalty_cards_contracts c
                   join public.credit_account_terms t on t.version = c.terms_version and t.requires_guarantor
                  where c.id = p_contract_id
                    and not exists (select 1 from public.commerce_guarantors g
                                     where g.contract_id = c.id and g.signed_at is not null));
$function$;
revoke all on function internal.commerce_guarantor_missing(uuid) from public, anon, authenticated;

-- The last word, under every writer: a line goes live only with its guarantor.
create or replace function internal.place_credit_lines_need_guarantor()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  if new.status = 'approved' and new.ended_at is null
     and (tg_op = 'INSERT' or old.status <> 'approved' or (old.accepted_at is null and new.accepted_at is not null))
     and not internal.commerce_guarantor_ok(new.commerce_account_id) then
    raise exception 'needs_guarantor: the guarantor has not signed this Commerce account' using errcode = 'check_violation';
  end if;
  return null;
end;
$function$;
revoke all on function internal.place_credit_lines_need_guarantor() from public, anon, authenticated;
create trigger place_credit_lines_need_guarantor after insert or update on public.place_credit_lines
  for each row execute function internal.place_credit_lines_need_guarantor();

-- What Admin reads of an account's guarantors, with the evidence: a JSON array,
-- the live one first, then every former owner's or former text's. The case file
-- of an unpaid debt (MESITA-7130) reads the same.
create or replace function internal.commerce_guarantors_evidence(p_commerce_account_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', g.id, 'state', case when g.signed_at is null then 'invited' else 'signed' end,
           -- The owner's signature beside it still stands.
           'live', c.ended_at is null and c.owner_current,
           'invited_at', g.invited_at, 'invited_by_name', g.invited_by_name,
           'consumer_id', g.consumer_id, 'legal_name', g.legal_name, 'phone', g.phone, 'email', g.email,
           'terms_version', g.terms_version, 'text_sha256', g.text_sha256, 'signed_at', g.signed_at,
           'ip', g.ip, 'user_agent', g.user_agent)
         order by (c.ended_at is null and c.owner_current) desc, g.invited_at desc), '[]'::jsonb)
    from public.commerce_guarantors g
    join public.loyalty_cards_contracts c on c.id = g.contract_id
   where g.commerce_account_id = p_commerce_account_id;
$function$;
revoke all on function internal.commerce_guarantors_evidence(uuid) from public, anon, authenticated;

-- ── 4. The doors ───────────────────────────────────────────────────────────

-- What the owner reads: {required, state, invited_at, signed_at, legal_name,
-- blocks_sales}. state: not_required | needs_contract | none | invited | signed.
-- blocks_sales: the live signature waits for its guarantor, so no credit sells.
create or replace function public.commerce_guarantor_state(p_place_id uuid)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select jsonb_build_object('blocks_sales', exists (
           select 1 from public.loyalty_cards_contracts l
            where l.commerce_account_id = internal.commerce_account_open_id(p_place_id)
              and l.ended_at is null and internal.commerce_guarantor_missing(l.id)))
  || case
    when not coalesce((select requires_guarantor from public.credit_account_terms order by seq desc limit 1), false)
      then jsonb_build_object('required', false, 'state', 'not_required')
    else coalesce((
      select jsonb_build_object('required', true,
               'state', case when g.id is null then 'none' when g.signed_at is null then 'invited' else 'signed' end,
               'invited_at', g.invited_at, 'signed_at', g.signed_at, 'legal_name', g.legal_name)
        from internal.commerce_account_contract(internal.commerce_account_open_id(p_place_id)) c
        left join public.commerce_guarantors g on g.contract_id = c.id),
      jsonb_build_object('required', true, 'state', 'needs_contract'))
  end;
$function$;

-- The owner makes the guarantor's link, or replaces it: the former one stops
-- working at once. Codes: bad_request, not_owner, not_required,
-- commerce_account_terminated, needs_contract, already_signed.
create or replace function public.commerce_guarantor_invite(p_place_id uuid, p_by uuid, p_by_name text, p_token_hash text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_account uuid;
  v_contract public.loyalty_cards_contracts;
  v_row public.commerce_guarantors;
begin
  if p_by is null or p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  -- The lock of a signature and of a handover, so neither happens meanwhile.
  perform pg_advisory_xact_lock(hashtext('place_verification:' || p_place_id::text));
  if internal.place_owner(p_place_id) is distinct from p_by then
    return jsonb_build_object('ok', false, 'code', 'not_owner');
  end if;
  if not coalesce((select requires_guarantor from public.credit_account_terms order by seq desc limit 1), false) then
    return jsonb_build_object('ok', false, 'code', 'not_required');
  end if;
  v_account := internal.commerce_account_open_id(p_place_id);
  if v_account is null and exists (select 1 from public.commerce_accounts a where a.place_id = p_place_id) then
    return jsonb_build_object('ok', false, 'code', 'commerce_account_terminated');
  end if;
  select * into v_contract from internal.commerce_account_contract(v_account);
  if v_contract.id is null then
    return jsonb_build_object('ok', false, 'code', 'needs_contract');
  end if;
  select * into v_row from public.commerce_guarantors where contract_id = v_contract.id for update;
  if v_row.signed_at is not null then
    return jsonb_build_object('ok', false, 'code', 'already_signed');
  end if;
  if v_row.id is null then
    insert into public.commerce_guarantors (commerce_account_id, place_id, contract_id, token_hash, invited_by, invited_by_name)
    values (v_account, p_place_id, v_contract.id, p_token_hash, p_by, left(nullif(btrim(p_by_name), ''), 200));
  else
    update public.commerce_guarantors
       set token_hash = p_token_hash, invited_by = p_by, invited_by_name = left(nullif(btrim(p_by_name), ''), 200), invited_at = now()
     where id = v_row.id;
  end if;
  return jsonb_build_object('ok', true, 'guarantor', public.commerce_guarantor_state(p_place_id));
end;
$function$;

-- What the link shows: {state: open|signed, place_name, account_number,
-- asked_by, terms_version, text, signed_at}. Null for a link that was replaced,
-- never existed, or whose owner's signature no longer stands. A signed one
-- keeps opening: it is the guarantor's copy of what they signed.
create or replace function public.commerce_guarantor_link(p_token_hash text)
 returns jsonb
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'state', case when g.signed_at is null then 'open' else 'signed' end,
    'place_name', p.name, 'account_number', a.number, 'asked_by', g.invited_by_name,
    'terms_version', c.terms_version, 'text', t.text, 'signed_at', g.signed_at)
    from public.commerce_guarantors g
    join public.loyalty_cards_contracts c on c.id = g.contract_id
    join public.credit_account_terms t on t.version = c.terms_version
    join public.commerce_accounts a on a.id = g.commerce_account_id
    join public.places p on p.id = g.place_id
   where g.token_hash = p_token_hash
     and (g.signed_at is not null
          or exists (select 1 from internal.commerce_account_contract(g.commerce_account_id) l where l.id = g.contract_id));
$function$;

-- The guarantor signs. The phone is the one their sign-in proved. Codes:
-- bad_name, bad_email, gone (an old link, or an owner's signature that no
-- longer stands), terms_changed, already_signed (by someone else),
-- needs_phone. The same person again answers {ok, replay: true}.
create or replace function public.commerce_guarantor_sign(
  p_token_hash text, p_consumer_id uuid, p_legal_name text, p_email text,
  p_terms_version text, p_ip text, p_user_agent text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
declare
  v_place uuid;
  v_row public.commerce_guarantors;
  v_contract public.loyalty_cards_contracts;
  v_name text := regexp_replace(btrim(coalesce(p_legal_name, '')), '\s+', ' ', 'g');
  v_email text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_phone text;
begin
  if length(v_name) > 200 or v_name !~ '^\S+( \S+)+$' then
    return jsonb_build_object('ok', false, 'code', 'bad_name');
  end if;
  if v_email is not null and (length(v_email) > 254 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$') then
    return jsonb_build_object('ok', false, 'code', 'bad_email');
  end if;
  select place_id into v_place from public.commerce_guarantors where token_hash = p_token_hash;
  if v_place is null then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  perform pg_advisory_xact_lock(hashtext('place_verification:' || v_place::text));
  -- Read again behind the lock: the owner may have just replaced the link.
  select * into v_row from public.commerce_guarantors where token_hash = p_token_hash for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if v_row.signed_at is not null then
    if v_row.consumer_id = p_consumer_id then
      return jsonb_build_object('ok', true, 'replay', true, 'signed_at', v_row.signed_at);
    end if;
    return jsonb_build_object('ok', false, 'code', 'already_signed');
  end if;
  select * into v_contract from internal.commerce_account_contract(v_row.commerce_account_id);
  if v_contract.id is distinct from v_row.contract_id then
    return jsonb_build_object('ok', false, 'code', 'gone');
  end if;
  if p_terms_version is distinct from v_contract.terms_version then
    return jsonb_build_object('ok', false, 'code', 'terms_changed', 'terms_version', v_contract.terms_version);
  end if;
  select '+' || ltrim(u.phone, '+') into v_phone
    from auth.users u
    join public.consumers k on k.id = u.id and k.deleted_at is null
   where u.id = p_consumer_id and u.phone_confirmed_at is not null and nullif(btrim(u.phone), '') is not null;
  if v_phone is null then
    return jsonb_build_object('ok', false, 'code', 'needs_phone');
  end if;
  update public.commerce_guarantors
     set consumer_id = p_consumer_id, legal_name = v_name, phone = v_phone, email = v_email,
         terms_version = v_contract.terms_version, text_sha256 = v_contract.text_sha256, signed_at = now(),
         ip = left(p_ip, 100), user_agent = left(p_user_agent, 400)
   where id = v_row.id
  returning * into v_row;
  return jsonb_build_object('ok', true, 'replay', false, 'signed_at', v_row.signed_at);
end;
$function$;

-- Which of these places sell no new credit because a signature is missing: a
-- new owner's (MESITA-7108) or the guarantor's.
create or replace function public.places_awaiting_signature(p_place_ids uuid[])
 returns setof uuid
 language sql
 stable security definer
 set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
  select c.place_id
    from public.loyalty_cards_contracts c
    join public.commerce_accounts a on a.id = c.commerce_account_id and a.status = 'open'
   where c.place_id = any(coalesce(p_place_ids, '{}'::uuid[])) and c.ended_at is null
     and (not c.owner_current or internal.commerce_guarantor_missing(c.id));
$function$;

do $grants$
declare
  f regprocedure;
begin
  foreach f in array array[
    'public.commerce_guarantor_state(uuid)'::regprocedure,
    'public.commerce_guarantor_invite(uuid, uuid, text, text)'::regprocedure,
    'public.commerce_guarantor_link(text)'::regprocedure,
    'public.commerce_guarantor_sign(text, uuid, text, text, text, text, text)'::regprocedure,
    'public.places_awaiting_signature(uuid[])'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end
$grants$;

-- ── 5. The functions that already decide ───────────────────────────────────

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- Approve: after every other check, under the line's row lock.
      ('public.admin_decide_credit_line(uuid, text, text, uuid)'::regprocedure,
       E'        return jsonb_build_object(''ok'', false, ''code'', ''stripe_not_charging'');\n      end if;\n',
       E'        return jsonb_build_object(''ok'', false, ''code'', ''stripe_not_charging'');\n      end if;\n'
       || E'      -- MESITA-7125: the text asks for a guarantor and none has signed it.\n'
       || E'      if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then\n'
       || E'        return jsonb_build_object(''ok'', false, ''code'', ''needs_guarantor'');\n      end if;\n'),
      ('public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text)'::regprocedure,
       E'  v_before := public.place_credit_limit(p_place_id, p_livemode);\n',
       E'  -- MESITA-7125: a grant is live at once, so it needs the guarantor too.\n'
       || E'  if not internal.commerce_guarantor_ok(internal.commerce_account_open_id(p_place_id)) then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''needs_guarantor'');\n  end if;\n'
       || E'  v_before := public.place_credit_limit(p_place_id, p_livemode);\n'),
      ('public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text)'::regprocedure,
       E'    return jsonb_build_object(''ok'', false, ''code'', ''stripe_not_charging'');\n  end if;\n',
       E'    return jsonb_build_object(''ok'', false, ''code'', ''stripe_not_charging'');\n  end if;\n'
       || E'  -- MESITA-7125: the text asks for a guarantor and none has signed it.\n'
       || E'  if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''needs_guarantor'');\n  end if;\n'),
      ('public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure,
       'c.ended_at is null and not c.owner_current)',
       'c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id)))'),
      ('public.place_credit_room_batch(uuid[], boolean)'::regprocedure,
       'c.ended_at is null and not c.owner_current)',
       'c.ended_at is null and (not c.owner_current or internal.commerce_guarantor_missing(c.id)))'),
      ('public.admin_credit_lines(boolean)'::regprocedure,
       '''commerce_account_status'', ca.status)',
       '''commerce_account_status'', ca.status,
        ''guarantors'', internal.commerce_guarantors_evidence(ca.id))')
    ) as t (fn, v_old, v_new)
  loop
    v_def := pg_get_functiondef(r.fn);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-7125: % no longer reads the known way', r.fn;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end
$patch$;
