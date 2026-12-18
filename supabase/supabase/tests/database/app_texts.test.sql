-- MESITA-7421: the texts an admin changed. A save lands whole or not at all,
-- and never over somebody else's.

begin;

create extension if not exists pgtap with schema public;

select plan(9);

select ok(
  (select relrowsecurity from pg_class where oid = 'public.app_texts'::regclass)
    and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'app_texts')
    and not has_table_privilege('anon', 'public.app_texts', 'SELECT')
    and not has_table_privilege('authenticated', 'public.app_texts', 'SELECT'),
  'no client reads the table'
);
select ok(
  not has_function_privilege('anon', 'public.app_texts_save(jsonb, uuid)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.app_texts_save(jsonb, uuid)', 'EXECUTE'),
  'no client saves a text'
);
select ok(
  exists (select 1 from public.admin_reset_preserve where table_name = 'app_texts'),
  'a database reset keeps the texts'
);

select is(
  public.app_texts_save('[{"app":"web","key":"t7421.a","language":"en","value":"One"},
                          {"app":"web","key":"t7421.a","language":"es-MX","value":"Uno","source_text":"One"}]', null),
  'saved', 'a new text needs no stamp'
);
select is(
  public.app_texts_save('[{"app":"web","key":"t7421.b","language":"en","value":"Two"},
                          {"app":"web","key":"t7421.a","language":"en","value":"Uno!"}]', null),
  'conflict', 'a text that has a row refuses a save that did not read it'
);
select is_empty(
  $$select 1 from public.app_texts where key = 't7421.b'$$,
  'and the rest of that save did not land'
);
select is(
  public.app_texts_save((select jsonb_agg(jsonb_build_object('app', app, 'key', key, 'language', language,
      'value', case language when 'en' then 'First' end, 'expected', updated_at))
    from public.app_texts where key = 't7421.a'), null),
  'saved', 'with the stamps it read, the save lands'
);
select results_eq(
  $$select language, value from public.app_texts where key = 't7421.a'$$,
  $$values ('en'::text, 'First'::text)$$,
  'one text changed and the reset one is gone'
);
select throws_ok(
  $$select public.app_texts_save('[{"app":"web","key":"t7421.c","language":"en","value":"  "}]', null)$$,
  '23514', null, 'a blank text is refused'
);

select * from finish();
rollback;
