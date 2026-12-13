-- MESITA-6780 — the waiter's side proves it is the place's: paired phones.
--
-- A waiter has no account, and the guest's phone holds its own QR token, so a
-- hand-made call with no session could be any waiter: open a bill on the
-- guest's own QR, send any amount and Receive it. Now the owner pairs each
-- waiter phone once from Business, and service-sign-in answers a scan token
-- only to a call carrying a live phone key of the QR's place
-- (_shared/bills/waiter-phones.ts).
--
-- One row per paired phone. key_hash is the SHA-256 of the key the phone
-- keeps; pair_jti is the pairing QR's id, unique so one QR pairs one phone.
-- Removing a phone stamps removed_at (the row stays for the record).
-- EF-only: RLS on, no policy, no client grant.
--
-- Additive: one new table. Rollback: drop the table.

create table if not exists public.place_waiter_phones (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  pair_jti text not null unique,
  label text not null check (char_length(label) between 1 and 40),
  paired_by uuid,
  paired_at timestamptz not null default now(),
  last_seen_at timestamptz,
  removed_at timestamptz,
  removed_by uuid
);

create index if not exists place_waiter_phones_live_idx
  on public.place_waiter_phones (place_id) where removed_at is null;

comment on table public.place_waiter_phones is
  'MESITA-6780: the waiter phones a place''s owner paired from Business. service-sign-in gives a scan token only to a call carrying a live key of the QR''s place. EF-only.';
comment on column public.place_waiter_phones.key_hash is
  'MESITA-6780: SHA-256 (hex) of the phone''s key; the key itself is stored only on the phone.';
comment on column public.place_waiter_phones.pair_jti is
  'MESITA-6780: the pairing QR''s id; unique, so one pairing QR pairs one phone once.';

alter table public.place_waiter_phones enable row level security;
revoke all on table public.place_waiter_phones from public, anon, authenticated;
grant all on table public.place_waiter_phones to service_role;
