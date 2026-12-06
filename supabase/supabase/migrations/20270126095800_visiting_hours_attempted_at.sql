-- The Visiting hours backfill stamps the places it tried and could not build
-- (MESITA-6180), so the next run starts with the places never tried.
-- Additive and idempotent: a nullable column, no backfill, no index (the
-- backfill reads at most a few thousand ready places with no table).
alter table public.place_enrichment add column if not exists visiting_hours_attempted_at timestamptz;

comment on column public.place_enrichment.visiting_hours_attempted_at is
  'MESITA-6180: when the Visiting hours backfill last tried this place and built no table (none or failed). Null = never tried. The backfill orders by it, nulls first.';
