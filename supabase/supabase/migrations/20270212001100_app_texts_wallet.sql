-- MESITA-8178 (Pato, 2026-12-30): every app has its Translation page, so the
-- sentences Mesita Wallet says its own way are an app of texts (`wallet`).
-- Nothing was ever saved there, so no row moves.
--
-- Rollback: delete the rows of `wallet`, then put the six-app check back.

alter table public.app_texts drop constraint if exists app_texts_app_check;
alter table public.app_texts add constraint app_texts_app_check
  check (app in ('phone', 'wallet', 'web', 'place', 'business', 'service', 'checkout'));

comment on table public.app_texts is
  'MESITA-7421: the app texts an admin changed in Admin › Translation. One row per app (phone, wallet, web, place, business, service, checkout), flat catalog key and language; no row means the text in the repo''s catalogs stands. source_text is the English a translation was written from, so a later English change marks it. Written only by app_texts_save. EF-only.';
