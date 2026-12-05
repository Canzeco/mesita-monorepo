-- MESITA-5557 (Genesis M, "Offers override"; A5 build task 2): Mesita can
-- switch a place's vouchers and Pay Bill off, above the owner's own switches.
--
-- Two switches on the place's settings row, beside the owner's, and one
-- stamp for the last admin write (who, when, the note). The owner's columns
-- are never touched, so clearing a switch returns the place to the owner's
-- own settings.
--
--   admin_vouchers_off   no voucher sells here (moneyState reads it)
--   admin_pay_off        no bill is opened here (service-bill-open reads it)
--
-- Additive and idempotent: both switches default false, so every live row
-- reads exactly as before. A constant default is a catalog-only change, no
-- table rewrite. The columns stay EF-only: anon and authenticated hold a
-- column grant on five other columns of this table and nothing here
-- (20261203070000_places_split.sql); admin-place-offers-set is the one
-- writer, through the service role.

alter table public.place_settings
  add column if not exists admin_vouchers_off boolean not null default false,
  add column if not exists admin_pay_off boolean not null default false,
  add column if not exists admin_offers_by uuid,
  add column if not exists admin_offers_at timestamptz,
  add column if not exists admin_offers_note text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'place_settings_admin_offers_note_len'
       and conrelid = 'public.place_settings'::regclass
  ) then
    alter table public.place_settings
      add constraint place_settings_admin_offers_note_len
      check (admin_offers_note is null or length(admin_offers_note) <= 500);
  end if;
end $$;

comment on column public.place_settings.admin_vouchers_off is
  'MESITA-5557: Mesita switched this place''s vouchers off, above the owner''s switches. Written only by admin-place-offers-set.';
comment on column public.place_settings.admin_pay_off is
  'MESITA-5557: Mesita switched Pay Bill off at this place: no bill is opened. Written only by admin-place-offers-set.';
comment on column public.place_settings.admin_offers_by is
  'MESITA-5557: the super-admin (auth user id) who last wrote the two admin switches.';
comment on column public.place_settings.admin_offers_at is
  'MESITA-5557: when the two admin switches were last written.';
comment on column public.place_settings.admin_offers_note is
  'MESITA-5557: the note of the last admin write of the two switches (at most 500 characters).';
