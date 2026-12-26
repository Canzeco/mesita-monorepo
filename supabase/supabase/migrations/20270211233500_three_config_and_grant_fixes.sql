-- MESITA-7912 (with MESITA-7926, MESITA-7939): three small config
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
