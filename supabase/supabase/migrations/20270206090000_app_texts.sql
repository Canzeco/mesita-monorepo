-- MESITA-7421 (Pato, 2026-12-18): the apps' text comes from the backend and
-- is edited in Admin › Translation. The repo's catalogs stay the first version
-- of every text (_shared/texts/catalogs.ts); this table holds only what an
-- admin changed, one row per app, key and language. Deleting a row gives the
-- repo's text back.
--
-- Rollback: drop the function and the table, delete the app_texts row from
-- admin_reset_preserve. Every app then reads the repo's texts.

create table if not exists public.app_texts (
  app text not null check (app in ('phone', 'web', 'place', 'business')),
  key text not null check (key <> '' and length(key) <= 200),
  language text not null check (language in ('en', 'es-MX')),
  value text not null check (btrim(value) <> '' and length(value) <= 2000),
  -- The English a translation was written from; null on an English row.
  source_text text,
  updated_at timestamptz not null default clock_timestamp(),
  updated_by uuid,
  primary key (app, key, language)
);

alter table public.app_texts enable row level security;
revoke all on public.app_texts from public, anon, authenticated;
grant select, insert, update, delete on public.app_texts to service_role;

comment on table public.app_texts is
  'MESITA-7421: the app texts an admin changed in Admin › Translation. One row per app (phone, web, place, business), flat catalog key and language; no row means the text in the repo''s catalogs stands. source_text is the English a translation was written from, so a later English change marks it. Written only by app_texts_save. EF-only.';

insert into public.admin_reset_preserve (table_name, reason) values
  ('app_texts', 'MESITA-7421: the texts an admin wrote for the apps are configuration, not operational data.')
on conflict (table_name) do nothing;

-- Every change of one save lands, or none does: a cell somebody else saved
-- since the page read it answers 'conflict' and nothing is written.
-- p_changes: [{ app, key, language, value|null, source_text|null, expected|null }]
-- where value null deletes the row and expected is the updated_at the page
-- read, null for a text that had no row.
create or replace function public.app_texts_save(p_changes jsonb, p_by uuid)
returns text
language plpgsql
set search_path = ''
as $$
begin
  lock table public.app_texts in share row exclusive mode;

  if exists (
    select 1
      from jsonb_to_recordset(p_changes) as c(app text, key text, language text, expected timestamptz)
      left join public.app_texts t on t.app = c.app and t.key = c.key and t.language = c.language
     where t.updated_at is distinct from c.expected
  ) then
    return 'conflict';
  end if;

  delete from public.app_texts t
   using jsonb_to_recordset(p_changes) as c(app text, key text, language text, value text)
   where t.app = c.app and t.key = c.key and t.language = c.language and c.value is null;

  insert into public.app_texts (app, key, language, value, source_text, updated_at, updated_by)
  select c.app, c.key, c.language, c.value, c.source_text, clock_timestamp(), p_by
    from jsonb_to_recordset(p_changes) as c(app text, key text, language text, value text, source_text text)
   where c.value is not null
  on conflict (app, key, language) do update
    set value = excluded.value, source_text = excluded.source_text,
        updated_at = excluded.updated_at, updated_by = excluded.updated_by;

  return 'saved';
end;
$$;

comment on function public.app_texts_save(jsonb, uuid) is
  'MESITA-7421: saves a batch of app texts, all or nothing; answers saved, or conflict when a text changed since the page read it. Service role only.';
revoke all on function public.app_texts_save(jsonb, uuid) from public, anon, authenticated;
grant execute on function public.app_texts_save(jsonb, uuid) to service_role;
