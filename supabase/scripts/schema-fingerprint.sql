-- The schema as one list: one row per object, its kind, its name and its
-- definition as Postgres prints it. Read-only (catalogs and cron.job only).
--
-- Run it on the database CI builds from the migrations and on the cloud, then
-- `deno task schema-drift <ci.json> <cloud.json>` prints what differs: an
-- object changed by hand in the cloud, or a migration the cloud never ran
-- (MESITA-7800). Rows cover schema `public`, every policy on `public` and
-- `storage`, our triggers on other schemas' tables, pg_cron's jobs, the
-- public tables in a publication and storage buckets.
--
-- Objects an extension owns are left out: they come with the image, not with
-- a migration.
with ext_owned as (
  select d.classid, d.objid from pg_depend d where d.deptype = 'e'
),
rels as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.reloptions, c.relacl
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and not exists (select 1 from ext_owned e where e.classid = 'pg_class'::regclass and e.objid = c.oid)
)
select kind, name, def from (
  -- Tables, views, sequences: kind, row security, storage options.
  select 'relation' as kind, r.relname::text as name,
    concat_ws(' ', 'kind=' || r.relkind::text, 'rls=' || r.relrowsecurity, 'force=' || r.relforcerowsecurity,
      'options=' || coalesce(array_to_string(r.reloptions, ','), '')) as def
  from rels r where r.relkind in ('r', 'p', 'v', 'm', 'S', 'f')

  union all
  -- Columns of tables, views and composite types.
  select 'column', r.relname || '.' || a.attname,
    concat_ws(' ', format_type(a.atttypid, a.atttypmod),
      case when a.attnotnull then 'not null' end,
      case when a.attidentity <> '' then 'identity=' || a.attidentity::text end,
      case when a.attgenerated <> '' then 'generated=' || a.attgenerated::text end,
      'default=' || coalesce(pg_get_expr(ad.adbin, ad.adrelid), ''))
  from rels r
  join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  left join pg_attrdef ad on ad.adrelid = a.attrelid and ad.adnum = a.attnum
  where r.relkind in ('r', 'p', 'v', 'm', 'c', 'f')

  union all
  select 'column_grant', r.relname || '.' || a.attname, a.attacl::text
  from rels r
  join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
  where a.attacl is not null

  union all
  select 'constraint', r.relname || '.' || con.conname,
    pg_get_constraintdef(con.oid) || case when con.convalidated then '' else ' [not validated]' end
  from rels r join pg_constraint con on con.conrelid = r.oid

  union all
  select 'index', i.relname::text, pg_get_indexdef(i.oid) || case when x.indisvalid then '' else ' [invalid]' end
  from rels r
  join pg_index x on x.indrelid = r.oid
  join pg_class i on i.oid = x.indexrelid

  union all
  select 'view', r.relname::text, pg_get_viewdef(r.oid, true)
  from rels r where r.relkind in ('v', 'm')

  union all
  select 'sequence', s.sequencename::text,
    concat_ws(' ', s.data_type::text, 'start=' || s.start_value, 'inc=' || s.increment_by,
      'min=' || s.min_value, 'max=' || s.max_value, 'cycle=' || s.cycle)
  from pg_sequences s where s.schemaname = 'public'

  union all
  select 'grant', r.relname::text, coalesce(r.relacl::text, '')
  from rels r where r.relkind in ('r', 'p', 'v', 'm', 'S', 'f')

  union all
  select 'trigger', r.relname || '.' || t.tgname, pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text
  from rels r join pg_trigger t on t.tgrelid = r.oid and not t.tgisinternal

  union all
  -- Our triggers on tables outside `public` (auth.users, storage.objects):
  -- any trigger there that calls a function of ours.
  select 'trigger', tn.nspname || '.' || c.relname || '.' || t.tgname, pg_get_triggerdef(t.oid) || ' enabled=' || t.tgenabled::text
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace tn on tn.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid
  join pg_namespace pn on pn.oid = p.pronamespace
  where not t.tgisinternal and tn.nspname <> 'public' and pn.nspname = 'public'

  union all
  -- Functions and procedures, by their identity arguments: an overload is its own row.
  select 'function', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', pg_get_functiondef(p.oid)
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prokind in ('f', 'p')
    and not exists (select 1 from ext_owned e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)

  union all
  select 'aggregate', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')',
    concat_ws(' ', 'sfunc=' || a.aggtransfn::text, 'stype=' || format_type(a.aggtranstype, null),
      'final=' || a.aggfinalfn::text, 'init=' || coalesce(a.agginitval, ''))
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  join pg_aggregate a on a.aggfnoid = p.oid
  where n.nspname = 'public'
    and not exists (select 1 from ext_owned e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)

  union all
  select 'function_grant', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', coalesce(p.proacl::text, '')
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and not exists (select 1 from ext_owned e where e.classid = 'pg_proc'::regclass and e.objid = p.oid)

  union all
  select 'enum', t.typname::text, (select string_agg(e.enumlabel, ',' order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)
  from pg_type t
  join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' and t.typtype = 'e'

  union all
  select 'domain', t.typname::text,
    concat_ws(' ', format_type(t.typbasetype, t.typtypmod), case when t.typnotnull then 'not null' end,
      (select string_agg(pg_get_constraintdef(c.oid), ' ' order by c.conname) from pg_constraint c where c.contypid = t.oid))
  from pg_type t
  join pg_namespace n on n.oid = t.typnamespace
  where n.nspname = 'public' and t.typtype = 'd'

  union all
  -- Policies on our tables and on Storage's (storage.objects carries ours too).
  select 'policy', pol.schemaname || '.' || pol.tablename || '.' || pol.policyname,
    concat_ws(' ', pol.permissive, 'for ' || pol.cmd, 'to ' || array_to_string(pol.roles, ','),
      'using (' || coalesce(pol.qual, '') || ')', 'check (' || coalesce(pol.with_check, '') || ')')
  from pg_policies pol where pol.schemaname in ('public', 'storage')

  union all
  select 'default_grant', pg_get_userbyid(d.defaclrole) || '.' || d.defaclobjtype::text, d.defaclacl::text
  from pg_default_acl d
  join pg_namespace n on n.oid = d.defaclnamespace
  where n.nspname = 'public'

  union all
  select 'schema_grant', n.nspname::text, coalesce(n.nspacl::text, '')
  from pg_namespace n where n.nspname = 'public'

  union all
  -- The version is its own row: the cloud image and the CI image differ in it.
  select 'extension', e.extname::text, 'schema=' || n.nspname
  from pg_extension e join pg_namespace n on n.oid = e.extnamespace

  union all
  select 'extension_version', e.extname::text, e.extversion from pg_extension e

  union all
  select 'publication', pt.pubname || '.' || pt.schemaname || '.' || pt.tablename, 'published'
  from pg_publication_tables pt where pt.schemaname = 'public'

  union all
  -- cron.job and storage.buckets are read through a string, so a database
  -- without pg_cron or Storage's tables still answers.
  select 'cron', x.name, x.def
  from xmltable('/table/row' passing (
    case when to_regclass('cron.job') is null then '<table/>'::xml
    else query_to_xml($q$select coalesce(jobname, jobid::text) as name,
      concat_ws(' ', 'schedule=' || schedule, 'active=' || active, 'database=' || database, 'command=' || command) as def
      from cron.job$q$, false, false, '') end
  ) columns name text path 'name', def text path 'def') x

  union all
  select 'bucket', x.name, x.def
  from xmltable('/table/row' passing (
    case when to_regclass('storage.buckets') is null then '<table/>'::xml
    else query_to_xml($q$select id as name,
      concat_ws(' ', 'public=' || public, 'limit=' || coalesce(file_size_limit::text, ''),
        'mime=' || coalesce(array_to_string(allowed_mime_types, ','), '')) as def
      from storage.buckets$q$, false, false, '') end
  ) columns name text path 'name', def text path 'def') x
) fingerprint
order by kind, name;
