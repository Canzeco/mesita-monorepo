-- MESITA-7933, 2 of 2: drop pay_bills.token_hash, prev_token_hash and
-- prev_token_until, and the two hex CHECKs that only guard them.
--
-- They held the hash of a bill's own QR token, from when the guest showed one
-- after accepting. No bill is found by them: the waiter scans the guest's QR,
-- whose hashes are in public.pay_codes (same column names, not touched here).
-- The Edge Function mints a token only to hash it and throws it away.
--
-- Production, read-only, 2026-12-26 UTC:
--   * pay_bills holds 0 rows, so 0 values in the three columns;
--   * all three are nullable, with no default, no column privilege, no index,
--     no unique constraint, no foreign key and no publication; pg_depend holds
--     only pay_bills_token_hash_check and pay_bills_prev_token_hash_check;
--   * no view, policy, trigger (definition or column list), column default,
--     rule or cron.job command names them;
--   * of the function bodies, only pay_bill_accept and pay_bill_accept_card
--     wrote token_hash (gone in 1 of 2) and only pay_bill_reissue_token used
--     the other two (dropped in MESITA-7922). pay_bill_open, pay_code_place and
--     pay_code_set use the same names on pay_codes, wallet_* on wallet_gifts,
--     commerce_guarantor_* on commerce_guarantors;
--   * functions that select a whole pay_bills row read named fields from it,
--     never these, and none takes or returns the row type;
--   * no deployed Edge Function selects, filters or writes them on pay_bills.
--
-- Data: a bill holding a value is copied first to
-- internal.pay_bills_token_hash_7933_backup (hashes, never a token). RLS on, no
-- client grant, no foreign key.
--
-- Lock: catalog-only, no rewrite, but ACCESS EXCLUSIVE on pay_bills.
-- lock_timeout is 3s, so behind a long reader it fails and is retried.
--
-- Rollback: a follow-up migration runs
--   alter table public.pay_bills
--     add column if not exists token_hash text
--       constraint pay_bills_token_hash_check check (token_hash is null or token_hash ~ '^[0-9a-f]{64}$'),
--     add column if not exists prev_token_hash text
--       constraint pay_bills_prev_token_hash_check check (prev_token_hash is null or prev_token_hash ~ '^[0-9a-f]{64}$'),
--     add column if not exists prev_token_until timestamptz;
--   update public.pay_bills p
--      set token_hash = b.token_hash, prev_token_hash = b.prev_token_hash, prev_token_until = b.prev_token_until
--     from internal.pay_bills_token_hash_7933_backup b
--    where b.bill_id = p.id;

do $lock$ begin
  perform set_config('lock_timeout', '3s', true);
end $lock$;

create table if not exists internal.pay_bills_token_hash_7933_backup (
  bill_id          uuid primary key,
  token_hash       text,
  prev_token_hash  text,
  prev_token_until timestamptz,
  backed_up_at     timestamptz not null default now()
);

alter table internal.pay_bills_token_hash_7933_backup enable row level security;

revoke all on table internal.pay_bills_token_hash_7933_backup from public, anon, authenticated;

comment on table internal.pay_bills_token_hash_7933_backup is
  'MESITA-7933: the bills that held a token_hash, prev_token_hash or prev_token_until, copied before the three columns were dropped. Hashes, never a token. Kept for a rollback; nothing reads it.';

do $$
begin
  if exists (
    select 1 from pg_attribute
     where attrelid = 'public.pay_bills'::regclass
       and attname = 'token_hash' and not attisdropped
  ) then
    execute $copy$
      insert into internal.pay_bills_token_hash_7933_backup (bill_id, token_hash, prev_token_hash, prev_token_until)
      select id, token_hash, prev_token_hash, prev_token_until from public.pay_bills
       where token_hash is not null or prev_token_hash is not null or prev_token_until is not null
      on conflict (bill_id) do nothing
    $copy$;
  end if;
end;
$$;

-- contract-drop-ok: unused no function reads or writes it on pay_bills; pay-bill-staff.ts names the pay_codes column
alter table public.pay_bills drop column if exists token_hash;
-- contract-drop-ok: unused no function reads or writes it on pay_bills; pay-bill-staff.ts names the pay_codes column
alter table public.pay_bills drop column if exists prev_token_hash;
alter table public.pay_bills drop column if exists prev_token_until;
