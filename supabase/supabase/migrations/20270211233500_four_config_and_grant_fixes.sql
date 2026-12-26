-- MESITA-7912 (with MESITA-7926, MESITA-7939, MESITA-7917): four small config
-- and grant fixes. Each block stands alone and runs again safely.
--
-- Production, read-only, 2026-12-26:
--
-- 1. MESITA-7912. The cron jobs alarm-adds, check-google-ids and push-bids are
--    the only three whose command holds a literal project URL; the other nine
--    HTTP jobs read the Vault secret project_url (MESITA-6197), so a restored
--    copy or a new project does not call production. The secret exists once and
--    equals the literal address, so every request stays the same. Only the URL
--    expression changes: cron.alter_job gets the command alone, so the name,
--    schedule, database, user and active flag stay; the block refuses the
--    change if putting the literal back does not give the old command again.
--
-- 2. MESITA-7926. place_categories (one row, 'undefined') was SELECT-able by
--    anon and authenticated, and nothing reads it as a client. Its readers are
--    seed_place_categories, admin_reset_database and the SECURITY INVOKER
--    trigger function internal.places_taxonomy, which runs on an INSERT or
--    UPDATE of places. anon and authenticated hold no table or column write
--    privilege on places, so no client role fires it.
--
-- 3. MESITA-7939. cashback_defaults.voucher_fee_min_bps and
--    voucher_fee_max_bps have no reader: no function, view, policy, trigger or
--    index names them, and no SQL reads the whole row but
--    internal.cashback_defaults_log, whose snapshots lose two constant keys.
--    One ALTER TABLE drops them with their CHECK and puts the lock back on
--    voucher_fee_bps alone, so the fee is 500 at every instant. The one row
--    (500 and 500) is copied first.
--
-- 4. MESITA-7917. app_config.discovery_config.params.recipes and params.mix
--    were replaced by params.feeds (MESITA-7432). The one path SQL reads under
--    them is params.mix.growthWeightCap (catalog_rank_lanes, map_rank_lanes):
--    it is not set, and both fall back to 0.5 when it is absent, so the ranks
--    do not change. Both values are copied first.
--
-- Rollback: a follow-up migration runs the part it needs.
--   1. select cron.alter_job(job_id := j.jobid, command := replace(j.command,
--        '(select decrypted_secret from vault.decrypted_secrets where name = ''project_url'') || ''/functions/v1/',
--        '''https://yjalywfzdelacdzccpgb.supabase.co/functions/v1/'))
--        from cron.job j
--       where j.jobname in ('alarm-adds', 'check-google-ids', 'push-bids');
--   2. grant select on public.place_categories to anon, authenticated;
--      create policy place_categories_select_all on public.place_categories
--        for select to anon, authenticated using (true);
--   3. alter table public.cashback_defaults
--        add column voucher_fee_min_bps integer not null default 500,
--        add column voucher_fee_max_bps integer not null default 500,
--        drop constraint cashback_defaults_fee_locked_check,
--        add constraint cashback_defaults_fee_locked_check check
--          (voucher_fee_min_bps = 500 and voucher_fee_bps = 500 and voucher_fee_max_bps = 500),
--        add constraint cashback_defaults_voucher_fee_chk check
--          (0 <= voucher_fee_min_bps and voucher_fee_min_bps <= voucher_fee_bps
--           and voucher_fee_bps <= voucher_fee_max_bps and voucher_fee_max_bps <= 2000);
--   4. update public.app_config c
--         set discovery_config = jsonb_set(jsonb_set(c.discovery_config,
--               '{params,recipes}', b.recipes), '{params,mix}', b.mix)
--        from internal.discovery_params_7917_backup b
--       where c.id = 1 and b.id = c.id;
--      The live values, should the backup be gone:
--        mix = {"adEvery":1,"premierMultiplier":3,"temperature":{"nearby":0.5,"popular":0.5}}
--        recipes = {"credits":{"batch":20,"distanceExp":5,"foursquareExponent":20,"googleExp":0.33,"halfKm":0.5,"offersExp":5,"premierExp":0,"starsExp":2,"timingExp":0},"map":{"batch":50,"distanceExp":2,"foursquareExponent":20,"googleExp":0.33,"halfKm":5,"offersExp":0,"premierExp":0,"starsExp":2,"timingExp":0.5},"mapPremier":{"batch":50,"distanceExp":2,"foursquareExponent":10,"googleExp":0.2,"halfKm":5,"offersExp":0,"premierExp":2,"starsExp":2,"timingExp":0.5},"nearby":{"batch":5,"distanceExp":5,"foursquareExponent":20,"googleExp":0.33,"halfKm":0.5,"offersExp":0,"premierExp":0,"starsExp":2,"timingExp":4},"nearbyPremier":{"batch":5,"distanceExp":5,"foursquareExponent":10,"googleExp":0.2,"halfKm":0.5,"offersExp":0,"premierExp":2,"starsExp":2,"timingExp":4},"pay":{"batch":20,"distanceExp":5,"foursquareExponent":20,"googleExp":0.33,"halfKm":0.5,"offersExp":10,"premierExp":0,"starsExp":2,"timingExp":0},"places":{"batch":10,"distanceExp":2,"foursquareExponent":20,"googleExp":0.33,"halfKm":3,"offersExp":0,"premierExp":0,"starsExp":2,"timingExp":2},"placesPremier":{"batch":10,"distanceExp":2,"foursquareExponent":10,"googleExp":0.2,"halfKm":3,"offersExp":0,"premierExp":2,"starsExp":2,"timingExp":2},"popular":{"batch":10,"distanceExp":3,"foursquareExponent":20,"googleExp":0.33,"halfKm":10,"offersExp":0,"premierExp":0,"starsExp":2,"timingExp":0.5},"popularPremier":{"batch":10,"distanceExp":3,"foursquareExponent":10,"googleExp":0.2,"halfKm":10,"offersExp":0,"premierExp":2,"starsExp":2,"timingExp":0.5}}

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

-- ━━━ 1. MESITA-7912: three cron jobs read the project URL from Vault ━━━━━━━

do $cron$
declare
  c_vault constant text := '(select decrypted_secret from vault.decrypted_secrets where name = ''project_url'') || ''/functions/v1/';
  j record;
  v_literal text;
  v_cmd text;
begin
  if not exists (select 1 from vault.secrets s where s.name = 'project_url') then
    raise warning 'MESITA-7912: Vault holds no project_url; the jobs keep their URL';
    return;
  end if;
  for j in
    select c.jobid, c.jobname, c.command
      from cron.job c
     where c.jobname in ('alarm-adds', 'check-google-ids', 'push-bids')
  loop
    v_literal := substring(j.command from '''https://[a-z0-9]+\.supabase\.co/functions/v1/');
    continue when v_literal is null;
    v_cmd := replace(j.command, v_literal, c_vault);
    if replace(v_cmd, c_vault, v_literal) <> j.command then
      raise exception 'MESITA-7912: % would change by more than its URL', j.jobname;
    end if;
    perform cron.alter_job(job_id := j.jobid, command := v_cmd);
  end loop;
end
$cron$;

-- ━━━ 2. MESITA-7926: place_categories is EF-only ━━━━━━━━━━━━━━━━━━━━━━━━━━

drop policy if exists place_categories_select_all on public.place_categories;
revoke all on table public.place_categories from anon, authenticated;

-- ━━━ 3. MESITA-7939: one voucher fee column, still locked at 500 ━━━━━━━━━━━

create table if not exists internal.cashback_defaults_fee_range_7939_backup (
  id                  boolean primary key,
  voucher_fee_min_bps integer not null,
  voucher_fee_max_bps integer not null,
  backed_up_at        timestamptz not null default now()
);
alter table internal.cashback_defaults_fee_range_7939_backup enable row level security;
revoke all on table internal.cashback_defaults_fee_range_7939_backup from public, anon, authenticated;
comment on table internal.cashback_defaults_fee_range_7939_backup is
  'MESITA-7939: the fee range of cashback_defaults (500 and 500), copied before its two columns were dropped. Kept for a rollback; nothing reads it.';

do $copy$
begin
  if (select count(*) from pg_attribute
       where attrelid = 'public.cashback_defaults'::regclass and not attisdropped
         and attname in ('voucher_fee_min_bps', 'voucher_fee_max_bps')) = 2 then
    execute $sql$
      insert into internal.cashback_defaults_fee_range_7939_backup (id, voucher_fee_min_bps, voucher_fee_max_bps)
      select id, voucher_fee_min_bps, voucher_fee_max_bps from public.cashback_defaults
      on conflict (id) do nothing
    $sql$;
  end if;
end
$copy$;

-- contract-drop-ok: #7130
alter table public.cashback_defaults
  drop constraint if exists cashback_defaults_voucher_fee_chk,
  drop constraint if exists cashback_defaults_fee_locked_check,
  drop column if exists voucher_fee_min_bps,
  drop column if exists voucher_fee_max_bps,
  add constraint cashback_defaults_fee_locked_check check (voucher_fee_bps = 500);

-- ━━━ 4. MESITA-7917: params.recipes and params.mix leave the stored config ━━

create table if not exists internal.discovery_params_7917_backup (
  id           integer primary key,
  recipes      jsonb,
  mix          jsonb,
  backed_up_at timestamptz not null default now()
);
alter table internal.discovery_params_7917_backup enable row level security;
revoke all on table internal.discovery_params_7917_backup from public, anon, authenticated;
comment on table internal.discovery_params_7917_backup is
  'MESITA-7917: app_config.discovery_config params.recipes and params.mix, copied before they were removed. Kept for a rollback; nothing reads it.';

insert into internal.discovery_params_7917_backup (id, recipes, mix)
select id, discovery_config #> '{params,recipes}', discovery_config #> '{params,mix}'
  from public.app_config
 where id = 1 and (discovery_config -> 'params') ?| array['recipes', 'mix']
on conflict (id) do nothing;

update public.app_config
   set discovery_config = discovery_config #- '{params,recipes}' #- '{params,mix}'
 where id = 1 and (discovery_config -> 'params') ?| array['recipes', 'mix'];
