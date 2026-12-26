-- MESITA-8035 (Pato, 2026-12-26, by voice: "merchant account"; the contract is
-- the "Merchant agreement"). The Commerce account is renamed Merchant account.
-- Words only, as in 20270206060100: the messages and notes SQL functions
-- write, and comments. Stored names and signed texts do not change.

-- Every function whose body says one of the three old phrases, patched in
-- place (pg_get_functiondef), so each keeps its body, owner, settings and
-- grants.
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
      and (p.prosrc like '%Commerce account%' or p.prosrc like '%Commerce agreement%' or p.prosrc like '%Commerce terms%')
  loop
    v_def := pg_get_functiondef(r.fn);
    v_def := replace(v_def, 'Commerce account', 'Merchant account');
    v_def := replace(v_def, 'Commerce agreement', 'Merchant agreement');
    v_def := replace(v_def, 'Commerce terms', 'Merchant terms');
    execute v_def;
  end loop;
end $$;

update public.admin_reset_preserve
set reason = replace(replace(replace(reason,
  'Commerce account', 'Merchant account'),
  'Commerce agreement', 'Merchant agreement'),
  'Commerce terms', 'Merchant terms')
where reason like '%Commerce account%' or reason like '%Commerce agreement%' or reason like '%Commerce terms%';

-- Comments on tables, columns and functions.
do $$
declare
  r record;
  v_new text;
begin
  for r in
    select c.oid::regclass as rel, a.attname, d.description
    from pg_description d
    join pg_class c on c.oid = d.objoid and d.classoid = 'pg_class'::regclass
    join pg_namespace n on n.oid = c.relnamespace
    left join pg_attribute a on a.attrelid = c.oid and a.attnum = d.objsubid and d.objsubid > 0
    where n.nspname in ('public', 'internal')
      and c.relkind in ('r', 'p', 'v', 'm')
      and (d.description like '%Commerce account%' or d.description like '%Commerce agreement%' or d.description like '%Commerce terms%')
  loop
    v_new := replace(replace(replace(r.description,
      'Commerce account', 'Merchant account'),
      'Commerce agreement', 'Merchant agreement'),
      'Commerce terms', 'Merchant terms');
    if r.attname is null then
      execute format('comment on %s %s is %L',
        case (select relkind from pg_class where oid = r.rel)
          when 'v' then 'view' when 'm' then 'materialized view' else 'table' end,
        r.rel, v_new);
    else
      execute format('comment on column %s.%I is %L', r.rel, r.attname, v_new);
    end if;
  end loop;
  for r in
    select p.oid::regprocedure as fn, d.description
    from pg_description d
    join pg_proc p on p.oid = d.objoid and d.classoid = 'pg_proc'::regclass
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'internal')
      and p.prokind = 'f'
      and (d.description like '%Commerce account%' or d.description like '%Commerce agreement%' or d.description like '%Commerce terms%')
  loop
    execute format('comment on function %s is %L', r.fn, replace(replace(replace(r.description,
      'Commerce account', 'Merchant account'),
      'Commerce agreement', 'Merchant agreement'),
      'Commerce terms', 'Merchant terms'));
  end loop;
end $$;
