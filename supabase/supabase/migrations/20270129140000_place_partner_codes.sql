-- MESITA-6554 — a place keeps its partner code.
--
-- Pato, 2026-12-09: "partner code can be saved … make a system to not being
-- required to input code every time you need to open premier checkout".
-- Before this the Premier page's code field was empty on every visit
-- (MESITA-5763).
--
--   place_partner_codes   one row per place: the partner code its owner
--                         entered last. The Edge Functions save it when a
--                         code checks valid for the owner (business-partner-
--                         code-check with save, or a Premier start that sent
--                         a valid code), and apply it by themselves at every
--                         Premier checkout for that place that sends none.
--                         Each start checks it again (expired, deactivated,
--                         own code), as a typed code is. Removing the row
--                         stops future discounts only: a purchase keeps its
--                         own partner_code, list amount and discount.
--
-- The code is a plain copy of partner_codes.code (a foreign key would keep a
-- code that Admin turns off from ever being deleted, and the check refuses a
-- deactivated one anyway). Behind genesis_partners, as every code is: off,
-- the row is never read. EF-only (RLS, no policies); client roles get nothing.
-- Additive: one table, no data changes.

create table if not exists public.place_partner_codes (
  place_id  uuid primary key references public.places (id) on delete cascade,
  code      text not null check (code ~ '^[A-Z0-9]{4,15}$'),
  saved_at  timestamptz not null default now()
);

comment on table public.place_partner_codes is
  'The partner code a place''s owner saved for Premier (MESITA-6554): one row per place, applied by the Premier starts when none is sent and checked again at each start. Written only by _shared/partners/saved-code.ts. EF-only (RLS, no policies). Client roles: no privileges.';

alter table public.place_partner_codes enable row level security;
revoke all on table public.place_partner_codes from public, anon, authenticated;
grant all on table public.place_partner_codes to service_role;
