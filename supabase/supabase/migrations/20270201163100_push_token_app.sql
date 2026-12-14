-- MESITA-6834 — a push token says which app registered it.
--
-- Since MESITA-6832 Mesita and Mesita Business are two store apps on one
-- account, and both register the account's install tokens here, so a person
-- with both apps got every push twice. `app` is 'consumer' (Mesita) or
-- 'business' (Mesita Business), sent by consumer-push-register. Guest pushes
-- go to consumer tokens; team pushes (bid_team) to business tokens, and to a
-- member's consumer tokens only while they have no business token.
--
-- Additive and idempotent: a NOT NULL column with a constant default (no
-- table rewrite; every existing row reads 'consumer', which is what it meant
-- until now), added with its CHECK in one statement that does nothing when
-- the column already exists. No grant changes: the table stays EF-only.
--
-- Rollback: `alter table public.consumer_push_tokens drop column app` once no
-- deployed function selects or writes it.

alter table public.consumer_push_tokens
  add column if not exists app text not null default 'consumer'
  constraint consumer_push_tokens_app_known check (app in ('consumer', 'business'));

comment on column public.consumer_push_tokens.app is
  'Which app registered this install: consumer (Mesita) or business (Mesita Business). Guest pushes go to consumer, team pushes to business (MESITA-6834).';
