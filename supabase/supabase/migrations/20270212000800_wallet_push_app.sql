-- MESITA-8153: Mesita Wallet, the guest app with only the wallet, registers its
-- push tokens under its own name. `mini` was the name of the app it was built
-- from (MESITA-8062, retired in MESITA-8124): a row that still says it stays
-- valid and is sent nothing (_shared/notifications/push.ts). Additive: no row
-- changes and every value allowed before is allowed now.
alter table public.consumer_push_tokens drop constraint consumer_push_tokens_app_known;
alter table public.consumer_push_tokens
  add constraint consumer_push_tokens_app_known check (app in ('consumer', 'business', 'mini', 'wallet'));
comment on column public.consumer_push_tokens.app is
  'Which app registered this install: consumer (Mesita), wallet (Mesita Wallet) or business (Mesita Business). Guest notices go to consumer, and to wallet when they are about one of the guest''s own places; team pushes to business, else consumer. mini is a retired app: its rows are sent nothing (MESITA-6834, MESITA-8062, MESITA-8153).';
