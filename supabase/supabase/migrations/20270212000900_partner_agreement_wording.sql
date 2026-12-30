-- MESITA-8151 (Pato, 2026-12-30: "so its not Merchant Agreement, is Partner
-- agreement"). A place that accepts prepayments is a Mesita Partner, and what
-- it signs is the Partner agreement. The account it opens stays the Merchant
-- account. Words only, as in 20270211234300: the messages and notes SQL
-- functions write, and comments. Stored names and signed texts do not change.

-- Every function whose body says either old phrase, patched in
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
      and (p.prosrc like '%Merchant agreement%' or p.prosrc like '%Merchant terms%')
  loop
    v_def := pg_get_functiondef(r.fn);
    v_def := replace(v_def, 'Merchant agreement', 'Partner agreement');
    v_def := replace(v_def, 'Merchant terms', 'Partner agreement');
    execute v_def;
  end loop;
end $$;

update public.admin_reset_preserve
set reason = replace(replace(reason,
  'Merchant agreement', 'Partner agreement'),
  'Merchant terms', 'Partner agreement')
where reason like '%Merchant agreement%' or reason like '%Merchant terms%';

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
      and (d.description like '%Merchant agreement%' or d.description like '%Merchant terms%')
  loop
    v_new := replace(replace(r.description,
      'Merchant agreement', 'Partner agreement'),
      'Merchant terms', 'Partner agreement');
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
      and (d.description like '%Merchant agreement%' or d.description like '%Merchant terms%')
  loop
    execute format('comment on function %s is %L', r.fn, replace(replace(r.description,
      'Merchant agreement', 'Partner agreement'),
      'Merchant terms', 'Partner agreement'));
  end loop;
end $$;
