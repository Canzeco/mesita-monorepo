-- MESITA-7211: consumers.phone is not unique. 0001_init.sql made it unique
-- (guests_phone_key), but production never had that constraint (read from
-- pg_constraint and pg_indexes on 2026-12-16 and 2026-12-17). The cloud is
-- right: a saved number can be unverified, so a unique key would let anyone
-- who types another person's number block its owner's sign-up
-- (consumer-profile-get inserts the Auth phone and would fail on 23505).
-- Auth's own auth.users.phone stays unique; that is the verified one.
-- In production this is a no-op; a database built from the repo loses the key.

alter table public.consumers drop constraint if exists guests_phone_key;
alter table public.consumers drop constraint if exists consumers_phone_key;
