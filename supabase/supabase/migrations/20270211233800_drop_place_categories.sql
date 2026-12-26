-- MESITA-7997, 2 of 2: drop public.place_categories, its seed and its row in
-- admin_reset_preserve. 1 of 2 took it out of the two functions that read it.
--
-- Production, read-only, 2026-12-26: one row, 'undefined'. No foreign key in
-- either direction, no trigger, view, publication, column default, generated
-- column, cron command or other table's policy names it. No app, script or
-- current Edge Function queries it. Deployed source, 338 functions listed,
-- copied and scanned, the 56 retired ones included: two kept for old phone
-- builds (consumer-web-create-place, consumer-web-get-place-create) still bundle
-- fetchPlaceCategories(), which nothing in them imports or calls.
-- MESITA-7912 already took the client grants and policy.
--
-- Data: the row is copied to internal.place_categories_7997_backup.
-- Lock: ACCESS EXCLUSIVE on this table only; lock_timeout is 3s, so it fails
-- and is retried, never queues.
--
-- Rollback: a follow-up migration runs the old definitions, verbatim, then the
-- rollback of 1 of 2:
--   create table public.place_categories (
--     slug       text not null constraint place_categories_pkey primary key,
--     label      text not null,
--     section    text not null constraint place_categories_section_check
--                  check (section = any (array['Food & Nightlife'::text, 'Experiences & Wellness'::text])),
--     sort_order smallint not null,
--     created_at timestamptz not null default now()
--   );
--   comment on table public.place_categories is 'Vocabulary. Client roles: SELECT only. MESITA-942.';
--   alter table public.place_categories enable row level security;
--   revoke all on table public.place_categories from anon, authenticated;
--   grant all on table public.place_categories to service_role;
--   insert into public.place_categories (slug, label, section, sort_order, created_at)
--   select slug, label, section, sort_order, created_at from internal.place_categories_7997_backup;
--   insert into public.admin_reset_preserve (table_name, reason)
--   values ('place_categories', 'category vocabulary — re-seeded on reset');
--
--   CREATE OR REPLACE FUNCTION public.seed_place_categories()
--    RETURNS void
--    LANGUAGE plpgsql
--    SET search_path TO ''
--   AS $function$
--   begin
--     insert into public.place_categories (slug, label, section, sort_order) values
--       ('undefined', '❓ Undefined', 'Food & Nightlife', 999)
--     on conflict (slug) do update set
--       label      = excluded.label,
--       section    = excluded.section,
--       sort_order = excluded.sort_order;
--     delete from public.place_categories where slug <> 'undefined';
--   end;
--   $function$;
--   revoke all on function public.seed_place_categories() from public, anon, authenticated;
--   grant execute on function public.seed_place_categories() to service_role;
--   comment on function public.seed_place_categories() is
--     'Admin/reset seed for place_categories + multi-parent Super membership. Service-role only.';

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

create table if not exists internal.place_categories_7997_backup (
  slug         text primary key,
  label        text not null,
  section      text not null,
  sort_order   smallint not null,
  created_at   timestamptz not null,
  backed_up_at timestamptz not null default now()
);

alter table internal.place_categories_7997_backup enable row level security;

revoke all on table internal.place_categories_7997_backup from public, anon, authenticated;

comment on table internal.place_categories_7997_backup is
  'MESITA-7997: the rows of public.place_categories, copied before the table was dropped. Kept for a rollback; nothing reads it.';

do $$
begin
  if to_regclass('public.place_categories') is not null then
    execute $copy$
      insert into internal.place_categories_7997_backup (slug, label, section, sort_order, created_at)
      select slug, label, section, sort_order, created_at from public.place_categories
      on conflict (slug) do nothing
    $copy$;
  end if;
end;
$$;

delete from public.admin_reset_preserve where table_name = 'place_categories';

drop function if exists public.seed_place_categories();

-- No cascade: a dependant must stop this.
drop table if exists public.place_categories;
