-- MESITA-7389 (Pato, 2026-12-18, on "Commerce agreement": "maybe commerce
-- account???"). What an owner signs is the Commerce account. Words only, as in
-- 20270206060000: the messages and notes SQL functions write, and comments.
-- Stored names and signed texts do not change.

-- Every function whose body says "Commerce agreement", patched in place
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
      and p.prosrc like '%Commerce agreement%'
  loop
    v_def := pg_get_functiondef(r.fn);
    v_def := replace(v_def, 'Commerce agreement', 'Commerce account');
    execute v_def;
  end loop;
end $$;

update public.admin_reset_preserve
set reason = replace(reason, 'Commerce agreement', 'Commerce account')
where reason like '%Commerce agreement%';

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
    where n.nspname in ('public', 'internal') and d.description like '%Commerce agreement%'
  loop
    if r.attname is null then
      execute format('comment on table %s is %L', r.rel, replace(r.description, 'Commerce agreement', 'Commerce account'));
    else
      execute format('comment on column %s.%I is %L', r.rel, r.attname, replace(r.description, 'Commerce agreement', 'Commerce account'));
    end if;
  end loop;
  for r in
    select p.oid::regprocedure as fn, d.description
    from pg_description d
    join pg_proc p on p.oid = d.objoid and d.classoid = 'pg_proc'::regclass
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'internal') and d.description like '%Commerce agreement%'
  loop
    execute format('comment on function %s is %L', r.fn, replace(r.description, 'Commerce agreement', 'Commerce account'));
  end loop;
end $$;
