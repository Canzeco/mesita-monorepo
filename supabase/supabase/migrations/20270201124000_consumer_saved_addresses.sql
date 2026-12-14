-- MESITA-6914 — saved addresses come back on the phone's Location window.
--
-- A signed-in guest saves an address they searched (Home, Work, Hotel or
-- Other) and picks it again later as the point Home, Map and Search rank
-- around, like Current location. The row follows the guest to every device.
--
-- A new table, not public.saved_locations (dropped by MESITA-6793): no pin
-- names, no Google name expiry, no ordering column. The address line is the
-- one the guest picked from the search and saved as theirs.
--
-- EF-only, like consumer_push_tokens: RLS on, no policies, client roles hold
-- nothing. consumer-saved-addresses-list reads the caller's own rows and
-- consumer-saved-address-save writes them, both keyed by the JWT's user id
-- (_shared/consumers/saved-addresses.ts, the one writer). A closed account's
-- rows are deleted with it (delete-history-free.ts PERSONAL).

create table public.consumer_saved_addresses (
  id uuid primary key default gen_random_uuid(),
  consumer_id uuid not null references public.consumers (id) on delete cascade,
  address_kind text not null check (address_kind in ('home', 'work', 'hotel', 'other')),
  address_line text not null check (length(address_line) between 1 and 400),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.consumer_saved_addresses is
  'MESITA-6914: a guest''s saved addresses (Home, Work, Hotel, Other), at most 8 per guest. EF-only (RLS, no policies; client privileges revoked).';

create index consumer_saved_addresses_consumer_idx
  on public.consumer_saved_addresses (consumer_id, created_at);

alter table public.consumer_saved_addresses enable row level security;
revoke all on table public.consumer_saved_addresses from public, anon, authenticated;
grant all on table public.consumer_saved_addresses to service_role;
