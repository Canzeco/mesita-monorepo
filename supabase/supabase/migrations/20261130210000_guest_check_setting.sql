-- MESITA-5271: "Is this your guest?" is an optional step of Visit Checkout.
-- Off by default (Pato, 2026-11-30: the step adds friction): the waiter goes
-- from the code straight to the bill. The owner turns it on in Business ›
-- Offers › Visit Checkout; visit-web-get-bill tells the waiter's page.

alter table public.place_payment_settings
  add column if not exists guest_check boolean not null default false;

comment on column public.place_payment_settings.guest_check is
  'MESITA-5271: the waiter checks the guest''s photo and name ("Is this your guest?") before typing the bill. Off by default.';
