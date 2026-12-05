-- MESITA-5826 — a push reads in the guest's language (Genesis L2, point 19:
-- the first language follows the device; the setting overrides it).
--
-- Before: a device token carried no language, so a guest who never chose one
-- in Settings (consumers.locale NULL, MESITA-5707) could only be pushed in
-- English.
--
-- After: consumer_push_tokens.locale, nullable: the phone's language when it
-- registered this install (consumer-push-register), as one of the message
-- catalogs' codes, the same three as consumers.locale. The push sender
-- (_shared/notifications/push.ts) writes each device's push in the guest's
-- saved locale, else this device's locale, else English. NULL = the install
-- registered before this column, or sent no language: English unless the
-- guest saved a language, until the install registers again.
--
-- Written only by savePushToken (_shared/consumers/push-tokens.ts), which
-- maps the phone's tag to one of the codes first.
--
-- Additive and idempotent: a nullable column with no default (no table
-- rewrite, every existing row reads NULL), added with its CHECK in one
-- statement that does nothing when the column already exists. No grant
-- changes: the table stays EF-only.
--
-- Rollback: `alter table public.consumer_push_tokens drop column locale` once
-- no deployed function selects or writes it.

alter table public.consumer_push_tokens
  add column if not exists locale text
  constraint consumer_push_tokens_locale_known check (locale in ('en', 'es-MX', 'pt-BR'));

comment on column public.consumer_push_tokens.locale is
  'The phone''s language when this install registered: en, es-MX or pt-BR. A push reads in consumers.locale, else this, else English (MESITA-5826).';
