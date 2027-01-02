-- MESITA-8238 (Pato, 2027-01-02: "remove guarantor"): nothing asks for a
-- guarantor any more. Step one of two: what reads one stops reading it.
--
-- Production, read 2027-01-02: commerce_guarantors holds no row, and none of
-- the four rows of credit_account_terms has requires_guarantor true. So no
-- refusal below has ever fired and no answer changes for any place. The gate
-- counts again and stops the whole migration if either is no longer true: a
-- signature is legal evidence.
--
--   1. credit_account_terms.requires_guarantor can only be false (CHECK): no
--      text can switch on a requirement that has no screens.
--   2. The trigger place_credit_lines_need_guarantor goes, with its function.
--   3. Fourteen functions are patched in place (pg_get_functiondef), as
--      20270202700000 put the guarantor in, so a migration that lands beside
--      this one is never undone. Each patch must match once or nothing runs.
--
-- Unchanged: who signs the Partner agreement, how a balance limit is asked
-- for, approved and goes live, the new owner's pause on sales, and how the
-- owner pays an ended account's debt.
--
-- Stays until the functions deployed with this merge are live: the empty
-- table, its evidence function, the column and the functions only the five
-- retired Edge Functions call (commerce_guarantor_state, _invite, _link, _sign
-- and _account). Step two drops them.
--
-- Rollback: a new migration that patches the same lines back.

begin;

set local lock_timeout = '5s';

do $gate$
begin
  if exists (select 1 from public.commerce_guarantors) then
    raise exception 'MESITA-8238: commerce_guarantors holds a row; a signature is legal evidence, nothing was changed';
  end if;
  if exists (select 1 from public.credit_account_terms where requires_guarantor) then
    raise exception 'MESITA-8238: a stored text requires a guarantor; nothing was changed';
  end if;
end;
$gate$;

alter table public.credit_account_terms
  add constraint credit_account_terms_no_guarantor check (not requires_guarantor);

drop trigger place_credit_lines_need_guarantor on public.place_credit_lines;
drop function internal.place_credit_lines_need_guarantor();

do $patch$
declare
  r record;
  v_def text;
begin
  for r in
    select * from (values
      -- Approve, grant, go live: no needs_guarantor.
      (1, 'public.admin_decide_credit_line(uuid, text, text, uuid, text)'::regprocedure,
       E'    -- MESITA-7125: the text asks for a guarantor and none has signed it.\n'
       || E'    if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then\n'
       || E'      return jsonb_build_object(''ok'', false, ''code'', ''needs_guarantor'');\n    end if;\n', ''),
      (2, 'public.admin_grant_credit_line(uuid, boolean, bigint, text, uuid, text, text)'::regprocedure,
       E'  -- MESITA-7125: a grant is live at once, so it needs the guarantor too.\n'
       || E'  if not internal.commerce_guarantor_ok(internal.commerce_account_open_id(p_place_id)) then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''needs_guarantor'');\n  end if;\n', ''),
      (3, 'public.place_credit_line_accept(uuid, uuid, boolean, numeric, date, text, bigint, text, uuid, text, text, text)'::regprocedure,
       E'  -- MESITA-7125: the text asks for a guarantor and none has signed it.\n'
       || E'  if not internal.commerce_guarantor_ok(v_line.commerce_account_id) then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''needs_guarantor'');\n  end if;\n', ''),
      -- What a place sells: only a new owner's missing signature stops it.
      (4, 'public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure,
       '(not c.owner_current or internal.commerce_guarantor_missing(c.id))', 'not c.owner_current'),
      (5, 'public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure,
       'Owner not current, guarantor missing, place closing', 'Owner not current, place closing'),
      (6, 'public.place_credit_room_batch(uuid[], boolean)'::regprocedure,
       '(not c.owner_current or internal.commerce_guarantor_missing(c.id))', 'not c.owner_current'),
      (7, 'public.places_awaiting_signature(uuid[])'::regprocedure,
       '(not c.owner_current or internal.commerce_guarantor_missing(c.id))', 'not c.owner_current'),
      (8, 'public.wallet_bid_place_room(uuid, boolean)'::regprocedure,
       '(not c.owner_current or internal.commerce_guarantor_missing(c.id))', 'not c.owner_current'),
      (9, 'internal.special_place_stop(uuid, boolean)'::regprocedure,
       E'    when exists (select 1 from public.loyalty_cards_contracts c\n'
       || E'                  where c.commerce_account_id = internal.commerce_account_open_id(p_place_id)\n'
       || E'                    and c.ended_at is null and internal.commerce_guarantor_missing(c.id)) then ''guarantor_missing''\n', ''),
      -- What Admin reads.
      (10, 'public.admin_credit_lines(boolean, text)'::regprocedure,
       E',\n        ''guarantors'', internal.commerce_guarantors_evidence(ca.id))', ')'),
      (11, 'public.commerce_collection_state(uuid, uuid)'::regprocedure,
       E'    ''has_guarantor'', exists (select 1 from internal.commerce_account_guarantor(a.id)),\n', ''),
      (12, 'public.commerce_case_file(uuid, uuid, uuid)'::regprocedure,
       E'    ''guarantor'', (select jsonb_build_object(\n'
       || E'        ''legal_name'', g.legal_name, ''phone'', g.phone, ''email'', g.email, ''terms_version'', g.terms_version,\n'
       || E'        ''text_sha256'', g.text_sha256, ''signed_at'', g.signed_at, ''ip'', g.ip, ''user_agent'', g.user_agent)\n'
       || E'       from internal.commerce_account_guarantor(a.id) g),\n', ''),
      (13, 'public.commerce_account_notice_add(uuid, uuid, text, text, date, text, uuid)'::regprocedure,
       'coalesce(p_sent_to, '''') not in (''owner'', ''guarantor'')', 'p_sent_to is distinct from ''owner'''),
      (14, 'public.commerce_account_notice_add(uuid, uuid, text, text, date, text, uuid)'::regprocedure,
       E'  if p_sent_to = ''guarantor'' and not exists (select 1 from internal.commerce_account_guarantor(a.id)) then\n'
       || E'    return jsonb_build_object(''ok'', false, ''code'', ''no_guarantor'');\n  end if;\n', ''),
      -- An ended account: the owner alone pays by card, and the owner and the
      -- place's team alone are told.
      (15, 'public.commerce_debt_payment_open(uuid, uuid, text, uuid, boolean, bigint)'::regprocedure,
       'or p_paid_by is null or p_paid_by not in (''owner'', ''guarantor'') or (p_paid_by = ''owner'' and p_payer_id is null) then',
       'or p_paid_by is distinct from ''owner'' or p_payer_id is null then'),
      (16, 'public.commerce_debt_payment_open(uuid, uuid, text, uuid, boolean, bigint)'::regprocedure,
       'if p_paid_by = ''owner'' and internal.place_owner(p_place_id) is distinct from p_payer_id then',
       'if internal.place_owner(p_place_id) is distinct from p_payer_id then'),
      (17, 'public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text)'::regprocedure,
       E'                 and m.consumer_id <> p_by\n              union all\n'
       || E'              -- MESITA-7130: who signed to answer for it, when there is a debt.\n'
       || E'              select g.consumer_id, ''guarantor_debt'', a.id::text || '':'' || g.consumer_id::text, a.owed_cents\n'
       || E'                from internal.commerce_account_guarantor(a.id) g\n'
       || E'               where v_owed > 0 and g.consumer_id <> p_by) t\n',
       E'                 and m.consumer_id <> p_by) t\n'),
      (18, 'public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text)'::regprocedure,
       'case n ->> ''kind'' when ''guarantor_debt'' then ''guarantor'' else ''owner'' end', '''owner'''),
      (19, 'public.commerce_account_terminate(uuid, uuid, bigint, boolean, uuid, text, text)'::regprocedure,
       E'     where n ->> ''kind'' = ''guarantor_debt''\n'
       || E'        or (n ->> ''kind'' = ''commerce_ended'' and (n ->> ''consumer_id'')::uuid = internal.place_owner(p_place_id));',
       E'     where n ->> ''kind'' = ''commerce_ended'' and (n ->> ''consumer_id'')::uuid = internal.place_owner(p_place_id);')
    ) as t (n, fn, v_old, v_new)
    order by n
  loop
    v_def := pg_get_functiondef(r.fn);
    if (length(v_def) - length(replace(v_def, r.v_old, ''))) <> length(r.v_old) then
      raise exception 'MESITA-8238: patch % of % no longer matches once', r.n, r.fn;
    end if;
    execute replace(v_def, r.v_old, r.v_new);
  end loop;
end;
$patch$;

-- The comments that named a guarantor.
comment on column public.credit_account_terms.requires_guarantor is
  'MESITA-8238: always false (CHECK). The guarantor was removed on 2027-01-02.';

do $comments$
declare
  r record;
  v_new text;
begin
  for r in
    select p.oid::regprocedure as fn, d.description
      from (values
        ('public.commerce_debt_payment_open(uuid, uuid, text, uuid, boolean, bigint)'::regprocedure),
        ('public.commerce_account_notice_add(uuid, uuid, text, text, date, text, uuid)'::regprocedure),
        ('internal.special_place_stop(uuid, boolean)'::regprocedure),
        ('public.admin_credit_lines(boolean, text)'::regprocedure),
        ('public.wallet_open_purchase(jsonb, jsonb, bigint)'::regprocedure)) as f (fn)
      join pg_proc p on p.oid = f.fn
      join pg_description d on d.objoid = p.oid and d.classoid = 'pg_proc'::regclass
  loop
    v_new := replace(r.description, 'An owner is checked here; who a guarantor is, is the caller''s to prove.', 'The owner is checked here.');
    v_new := replace(v_new, 'gave the owner or the guarantor by', 'gave the owner by');
    v_new := replace(v_new, ', not_ended, no_guarantor.', ', not_ended.');
    v_new := replace(v_new, 'guarantor_missing, ', '');
    v_new := replace(v_new, ', unlined_cents (0 in the special list) and the guarantors.', ' and unlined_cents (0 in the special list).');
    if v_new ~* 'guarantor' then
      raise exception 'MESITA-8238: the comment of % still names a guarantor: %', r.fn, v_new;
    end if;
    execute format('comment on function %s is %L', r.fn, v_new);
  end loop;
end;
$comments$;

-- Nothing that stays reads one. What is listed is what step two drops.
do $check$
declare
  v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_left
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal') and p.prokind <> 'a' and p.prosrc ~* 'guarantor'
     and p.proname not in ('commerce_guarantors_guard', 'commerce_guarantor_ok', 'commerce_guarantor_missing',
       'commerce_guarantors_evidence', 'commerce_account_guarantor', 'commerce_guarantor_state',
       'commerce_guarantor_invite', 'commerce_guarantor_link', 'commerce_guarantor_sign', 'commerce_guarantor_account');
  if v_left is not null then
    raise exception 'MESITA-8238: still reads a guarantor: %', v_left;
  end if;
end;
$check$;

commit;
