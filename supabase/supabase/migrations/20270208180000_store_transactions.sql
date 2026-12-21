-- MESITA-7583: purchases made through Apple's and Google's own payment sheet
-- (Add a place US$20 and a year of Premier US$200, both consumables), behind
-- the store_purchases flag, which is off. MESITA-7222 is the half only Pato
-- can do: the store agreements, the two products and the sandbox purchases.
--
-- One row per store transaction, keyed by the store and the store's own
-- transaction id: the server inserts it after the store's signed receipt is
-- checked and before anything is granted, so a receipt sent twice, or a
-- notification that repeats, finds its row and changes nothing.
--
-- Additive: one new table, EF-only. Nothing reads it while the flag is off.

create table public.store_transactions (
  id uuid primary key default gen_random_uuid(),
  store text not null check (store in ('apple', 'google')),
  -- The store's id for this purchase: Apple's transactionId, Google's orderId.
  store_transaction_id text not null check (length(store_transaction_id) between 1 and 255),
  product text not null check (product in ('place_add', 'premier_year')),
  -- Restrict: a store purchase is money history (delete-history-free.ts HISTORY).
  consumer_id uuid not null references public.consumers (id) on delete restrict,
  -- The purchase row the app named as the store's account token (Apple's
  -- appAccountToken, Google's obfuscatedAccountId); null until the grant
  -- is wired to it.
  purchase_row_id uuid,
  sandbox boolean not null,
  status text not null default 'verified'
    check (status in ('verified', 'granted', 'refunded')),
  purchased_at timestamptz,
  granted_at timestamptz,
  refunded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint store_transactions_one_per_store_id unique (store, store_transaction_id)
);
alter table public.store_transactions enable row level security;
revoke all on table public.store_transactions from public, anon, authenticated;
grant select, insert, update on table public.store_transactions to service_role;

create index store_transactions_consumer_idx on public.store_transactions (consumer_id);

comment on table public.store_transactions is
  'MESITA-7583: one Apple or Google in-app purchase (place_add or premier_year), inserted once the store''s signed receipt is checked and before anything is granted; the unique (store, store_transaction_id) makes a repeat a replay. Behind the store_purchases flag. EF-only.';
comment on column public.store_transactions.store_transaction_id is
  'The store''s own id for the purchase: Apple''s transactionId, Google''s orderId.';
comment on column public.store_transactions.purchase_row_id is
  'The purchase row the app sent as the store''s account token. Null until the grant is wired (MESITA-7222 first).';
comment on column public.store_transactions.status is
  'verified: the receipt checked, nothing granted yet · granted: the add or the Premier year ran once · refunded: the store refunded it and the grant was taken back.';
