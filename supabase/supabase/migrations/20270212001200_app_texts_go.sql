-- MESITA-8182: Mesita Go (go.mesita.ai) is an app of texts (`go`), edited in
-- Admin › Translation › Go. Nothing was ever saved there, so no row moves.
--
-- Rollback: delete the rows of `go`, then put the seven-app check back.

alter table public.app_texts drop constraint if exists app_texts_app_check;
alter table public.app_texts add constraint app_texts_app_check
  check (app in ('phone', 'wallet', 'web', 'place', 'business', 'service', 'go', 'checkout'));

comment on table public.app_texts is
  'MESITA-7421: the app texts an admin changed in Admin › Translation. One row per app (phone, wallet, web, place, business, service, go, checkout), flat catalog key and language; no row means the text in the repo''s catalogs stands. source_text is the English a translation was written from, so a later English change marks it. Written only by app_texts_save. EF-only.';
