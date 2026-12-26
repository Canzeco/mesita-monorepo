-- MESITA-8018, MESITA-7915, MESITA-7897: three empty leftovers go.
--
--   public.place_media_assets.likes_count, caption   always null; PR #7672
--       (MESITA-7993) made the one writer stop sending them.
--   public.wallet_gifts.code_hash   the 12-digit gift code of MESITA-3737; a
--       gift is a link only since MESITA-4223.
--   public.place_cashback_settings  a shell of place_id, updated_at and
--       updated_by: every place reads the cashback_defaults row (MESITA-5134).
--
-- Production, read-only, 2026-12-26 10:31Z:
--   place_media_assets  47 rows, 0 non-null likes_count, 0 non-null caption
--   wallet_gifts        0 rows
--   place_cashback_settings  0 rows
--
-- Proved read-only on production the same day:
--   * no view, materialized view, policy (any schema), trigger, index, column
--     default, column grant, cron job or publication names any of the three,
--     beyond the objects listed in the rollback below; no foreign key points
--     at place_cashback_settings; no function returns one of the row types.
--   * no function body names likes_count, caption or place_cashback_settings.
--     Three name code_hash (pay_bill_open, place_take_code_try,
--     place_code_spend_and_approve): a parameter, or another table's column.
--   * wallet_gifts has one insert, in wallet_send_credit, with a column list:
--     (sender_id, place_id, amount_cents, currency, livemode, token_hash,
--     token_sealed, request_id). The three functions that read a gift into a
--     wallet_gifts row variable (wallet_send_credit, wallet_claim_gift,
--     wallet_take_back_gift) use named fields only.
--   * the deployed source of every Edge Function: 338 listed, 338 copied, 338
--     scanned; the 282 with a folder on main match 52134a4e byte for byte.
--     None sends or selects wallet_gifts.code_hash or reads
--     place_cashback_settings. None of the 282 names likes_count or caption.
--     Two retired functions kept for old phone builds do
--     (consumer-web-create-place, consumer-web-get-place-create), in a write
--     they cannot reach: it follows an insert into place_profiles, a table
--     that is gone. Neither had a call in the last 24 hours of
--     function_edge_logs.
--
-- Data: nothing to copy on production. Each block below locks its table,
-- counts again, and only if a value exists copies it to an internal backup
-- table (row security on, no client grant) before the drop.
--
-- Lock: catalog-only changes, no rewrite. Dropping place_cashback_settings
-- also takes ACCESS EXCLUSIVE on places (its foreign key's triggers), so it
-- runs last. lock_timeout is 3s: behind a long reader the migration fails and
-- is retried instead of queueing reads behind it.
--
-- Rollback: a follow-up migration runs the statements below, the live
-- definitions read that day. Values, if any, come back from the backup tables.
--
--   alter table public.place_media_assets add column if not exists likes_count integer;
--   alter table public.place_media_assets add column if not exists caption text;
--   -- both: nullable, no default, constraint, index, comment or column grant
--
--   alter table public.wallet_gifts add column if not exists code_hash text;
--   alter table public.wallet_gifts add constraint wallet_gifts_code_hash_check
--     check (code_hash ~ '^[0-9a-f]{64}$');
--   comment on column public.wallet_gifts.code_hash is
--     'MESITA-3737: sha256 of "gift-code:<12 digits>", the code a friend can type in the Wallet instead of opening the link. Unique across every row and never cleared, so a code is never reused. Null on links sent before 2026-11-11.';
--   -- nullable, no default, index or column grant
--
--   create table if not exists public.place_cashback_settings (
--     place_id   uuid not null,
--     updated_at timestamptz not null default now(),
--     updated_by uuid,
--     constraint place_cashback_settings_pkey primary key (place_id),
--     constraint place_cashback_settings_place_id_fkey
--       foreign key (place_id) references public.places(id) on delete cascade
--   );
--   alter table public.place_cashback_settings owner to postgres;
--   alter table public.place_cashback_settings enable row level security;
--   -- no policy; relacl {postgres=arwdDxtm/postgres,service_role=arwdDxtm/postgres}
--   revoke all on table public.place_cashback_settings from public, anon, authenticated;
--   grant all on table public.place_cashback_settings to service_role;
--   create trigger place_cashback_settings_set_updated_at
--     before update on public.place_cashback_settings
--     for each row execute function internal.touch_updated_at();
--   comment on table public.place_cashback_settings is
--     'MESITA-4698, MESITA-4709: the owner''s cashback lines (Welcome = the guest''s first paid bill here, Returning = every later bill) in basis points, each one of Off/5/10/15/20 %, and the cap per bill in cents. No row = cashback_defaults. Written only by a business-* Edge Function. EF-only.';

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

-- ── place_media_assets.likes_count, caption ─────────────────────────────────

do $$
declare
  v_found boolean;
begin
  if (select count(*) from pg_attribute
       where attrelid = 'public.place_media_assets'::regclass
         and attname in ('likes_count', 'caption') and not attisdropped) = 2 then
    lock table public.place_media_assets in access exclusive mode;
    execute 'select exists (select 1 from public.place_media_assets
                             where likes_count is not null or caption is not null)' into v_found;
    if v_found then
      execute $copy$
        create table internal.place_media_assets_likes_caption_backup as
        select id as place_media_asset_id, likes_count, caption, now() as backed_up_at
          from public.place_media_assets
         where likes_count is not null or caption is not null
      $copy$;
      execute 'alter table internal.place_media_assets_likes_caption_backup enable row level security';
      execute 'revoke all on table internal.place_media_assets_likes_caption_backup from public, anon, authenticated';
    end if;
  end if;
end;
$$;

-- contract-drop-ok: #7672
alter table public.place_media_assets drop column if exists likes_count;
-- contract-drop-ok: #7672
alter table public.place_media_assets drop column if exists caption;

-- ── wallet_gifts.code_hash ──────────────────────────────────────────────────

do $$
declare
  v_found boolean;
begin
  if exists (select 1 from pg_attribute
              where attrelid = 'public.wallet_gifts'::regclass
                and attname = 'code_hash' and not attisdropped) then
    lock table public.wallet_gifts in access exclusive mode;
    execute 'select exists (select 1 from public.wallet_gifts where code_hash is not null)' into v_found;
    if v_found then
      execute $copy$
        create table internal.wallet_gifts_code_hash_backup as
        select id as wallet_gift_id, code_hash, now() as backed_up_at
          from public.wallet_gifts
         where code_hash is not null
      $copy$;
      execute 'alter table internal.wallet_gifts_code_hash_backup enable row level security';
      execute 'revoke all on table internal.wallet_gifts_code_hash_backup from public, anon, authenticated';
    end if;
  end if;
end;
$$;

-- contract-drop-ok: unused on wallet_gifts since MESITA-4223; the code_hash that functions name is place_verification_codes' or pay_codes'
alter table public.wallet_gifts drop column if exists code_hash;

-- ── place_cashback_settings ─────────────────────────────────────────────────

do $$
declare
  v_found boolean;
begin
  if to_regclass('public.place_cashback_settings') is not null then
    lock table public.place_cashback_settings in access exclusive mode;
    execute 'select exists (select 1 from public.place_cashback_settings)' into v_found;
    if v_found then
      execute $copy$
        create table internal.place_cashback_settings_backup as
        select s.*, now() as backed_up_at from public.place_cashback_settings s
      $copy$;
      execute 'alter table internal.place_cashback_settings_backup enable row level security';
      execute 'revoke all on table internal.place_cashback_settings_backup from public, anon, authenticated';
    end if;
  end if;
end;
$$;

-- contract-drop-ok: unused only comments name it; every place reads cashback_defaults (MESITA-5134)
drop table if exists public.place_cashback_settings;
