-- MESITA-7552 — the organization's name is asked at sign-up (Pato,
-- 2026-12-20: "when onboarding, user creating account, ask name of org").
-- organization_ensure still makes everyone's one organization with a name
-- drawn from theirs; named_at stays null until its owner saves a name, and
-- Mesita Business asks for one first while it is null. Organizations made
-- before today count as named: their people are past sign-up.
--
-- Rollback: alter table public.organizations drop column named_at;

alter table public.organizations add column named_at timestamptz;
update public.organizations set named_at = created_at where named_at is null;
comment on column public.organizations.named_at is
  'MESITA-7552: when its owner (or Mesita staff) last saved its name through business-organization-set; null while it still carries the name organization_ensure gave it, and Mesita Business asks for one.';
