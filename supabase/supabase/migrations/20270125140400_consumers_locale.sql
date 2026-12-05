-- MESITA-5707 — a guest's language is saved on their profile (Genesis L2,
-- point 19: English, Spanish and Brazilian Portuguese; the first language
-- follows the device, the setting overrides it).
--
-- Before: nothing stored a guest's language.
--
-- After: consumers.locale, nullable. NULL = the guest never chose: the app
-- follows the device's language. A value is the guest's own choice; it follows
-- them across devices and is what server-written text (a push, a notification
-- row) reads. The codes are the message catalogs' codes: en, es-MX (the one
-- Spanish catalog; any es-* device maps to it in the app) and pt-BR.
--
-- Written only by consumer-profile-update through writeConsumer
-- (_shared/consumers/consumer-doc.ts GUEST_LOCALES is this CHECK's twin).
--
-- Additive and idempotent: a nullable column with no default (no table
-- rewrite, every existing row reads NULL), added with its CHECK in one
-- statement that does nothing when the column already exists. No grant
-- changes: clients keep reading their own row under RLS and never write it.
--
-- Rollback: `alter table public.consumers drop column locale` once no
-- deployed function selects it.

alter table public.consumers
  add column if not exists locale text
  constraint consumers_locale_known check (locale in ('en', 'es-MX', 'pt-BR'));

comment on column public.consumers.locale is
  'The language the guest chose in Settings: en, es-MX or pt-BR. NULL = no choice: the app follows the device''s language, and server-written text falls back to the device''s language, then English (MESITA-5707).';
