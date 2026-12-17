-- MESITA-7224: who wants bids. Pato, 2026-12-17: bids stay out of the MVP and
-- only their promo launches; "Tell me when it's ready" on the phone's Coming
-- soon page saves the guest here, once. The count decides when bids open, and
-- the rows are who to tell.
--
-- One row per guest. EF-only: RLS on, no policies, client roles hold nothing.
-- consumer-bid-interest-get reads the caller's own row and
-- consumer-bid-interest-save writes it (_shared/wallet/bid-interest.ts, the
-- one writer). A closed account's row goes with it (delete-history-free.ts
-- PERSONAL).

create table public.bid_interest (
  consumer_id uuid primary key references public.consumers (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.bid_interest is
  'MESITA-7224: the guests who asked to be told when bids open, one row each. EF-only (RLS, no policies; client privileges revoked).';

alter table public.bid_interest enable row level security;
revoke all on table public.bid_interest from public, anon, authenticated;
grant all on table public.bid_interest to service_role;
