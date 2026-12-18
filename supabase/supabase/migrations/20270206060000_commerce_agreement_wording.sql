-- MESITA-7383 (Pato, 2026-12-18: "rename Credit Account to Commerce
-- everywhere"). The agreement an owner signs is the Commerce agreement. This
-- changes words only: the messages and notes SQL functions write, and the
-- comments on tables, columns and functions. Stored names keep the old words
-- (credit_account_terms, credit_account_signed) and no signed text is touched.

-- Every function whose body says "Credit Account", patched in place
-- (pg_get_functiondef), so each keeps its body, owner, settings and grants.
do $$
declare
  r record;
  v_def text;
begin
  for r in
    select p.oid::regprocedure as fn
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'internal')
      and p.prokind = 'f'
      and p.prosrc like '%Credit Account%'
  loop
    v_def := pg_get_functiondef(r.fn);
    v_def := replace(v_def, 'signed a Credit Account', 'signed a Commerce agreement');
    v_def := replace(v_def, 'Credit Account', 'Commerce agreement');
    execute v_def;
  end loop;
end $$;

-- The note on a line that came with the signature, on rows already written.
-- The guard on place_credit_lines refuses edits to a signed line, so this runs
-- only where no such row exists (none does today); a new line gets the new note
-- from place_credit_line_include above.
do $$
begin
  if exists (select 1 from public.place_credit_lines where decision_note = 'Comes with the Credit Account') then
    raise notice 'MESITA-7383: older lines keep the note "Comes with the Credit Account"';
  end if;
end $$;

update public.admin_reset_preserve
set reason = replace(reason, 'Credit Account', 'Commerce agreement')
where reason like '%Credit Account%';

-- Comments on tables, columns and functions.
do $$
declare
  r record;
begin
  for r in
    select c.oid::regclass as rel, a.attname, d.description
    from pg_description d
    join pg_class c on c.oid = d.objoid and d.classoid = 'pg_class'::regclass
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attribute a on a.attrelid = c.oid and a.attnum = d.objsubid and d.objsubid > 0
    where n.nspname in ('public', 'internal') and d.description like '%Credit Account%'
  loop
    if r.attname is null then
      execute format('comment on table %s is %L', r.rel, replace(r.description, 'Credit Account', 'Commerce agreement'));
    else
      execute format('comment on column %s.%I is %L', r.rel, r.attname, replace(r.description, 'Credit Account', 'Commerce agreement'));
    end if;
  end loop;
  for r in
    select p.oid::regprocedure as fn, d.description
    from pg_description d
    join pg_proc p on p.oid = d.objoid and d.classoid = 'pg_proc'::regclass
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'internal') and d.description like '%Credit Account%'
  loop
    execute format('comment on function %s is %L', r.fn, replace(r.description, 'Credit Account', 'Commerce agreement'));
  end loop;
end $$;
