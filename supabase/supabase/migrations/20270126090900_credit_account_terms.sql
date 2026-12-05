-- MESITA-5709 — The Credit Account text is stored and versioned, not a
-- constant in code.
--
-- Until now the text a place signs (the credits agreement, "the Credit
-- Account") was LOYALTY_CARDS_TERMS_TEXT in _shared/business/payments.ts, so
-- a new text needed a code change and a deploy. It now lives here, one row
-- per version, the same shape as credit_terms (the credit line texts):
-- version, text, sha256 (checked against the text), created_at, created_by.
-- A sibling table, not credit_terms with a kind: a credit line's
-- terms_version points into credit_terms, and a line must never be able to
-- name a Credit Account text.
--
-- The current version is the newest row (highest seq). Signing, the Offers
-- and Credit read, the Onboard page and the place-state read all take it from
-- here, so a new version is one reviewed insert and goes live without a
-- deploy: every place signed at an older version reads unsigned and is asked
-- to sign the new one.
--
-- A stored version is never updated or deleted (a trigger refuses it, and a
-- truncate): it is the text places signed. A new text is a new row.
--
-- Seed: package-2026-12, exactly the text of the constant at this commit, so
-- every stored loyalty_cards_contracts.text_sha256 still matches (checked
-- against production before merge: the one live signature and this row both
-- hash to e5c38b5b…). Older versions (draft-2026-11, package-2026-11) are
-- signed only by ended rows and are not seeded.
--
-- Additive and idempotent: a new table, its trigger, one insert on conflict
-- do nothing. No signature, switch or place is touched.

create table if not exists public.credit_account_terms (
  seq        bigint generated always as identity unique,
  version    text primary key check (version ~ '^[a-z0-9-]{1,64}$'),
  text       text not null check (length(text) > 0),
  sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  created_by text not null check (length(btrim(created_by)) > 0),
  check (sha256 = encode(sha256(convert_to(text, 'UTF8')), 'hex'))
);
alter table public.credit_account_terms enable row level security;
revoke all on table public.credit_account_terms from public, anon, authenticated, service_role;
grant select, insert on table public.credit_account_terms to service_role;
comment on table public.credit_account_terms is
  'MESITA-5709: the Credit Account (credits agreement) text by version. The current version is the highest seq; a signature (loyalty_cards_contracts) counts only at it. A new text is a new row (a reviewed insert, no deploy); a stored row is never updated or deleted (credit_account_terms_frozen). sha256 is checked against text. RLS on, no policy: Edge Functions only.';
comment on column public.credit_account_terms.created_by is
  'Who published the version: the issue or person, e.g. MESITA-5709.';

create or replace function internal.credit_account_terms_frozen()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
begin
  raise exception 'credit_account_terms_frozen: a stored Credit Account version is never edited or deleted; publish a new version instead'
    using errcode = '55000';
end;
$function$;
revoke all on function internal.credit_account_terms_frozen() from public, anon, authenticated;

drop trigger if exists credit_account_terms_frozen on public.credit_account_terms;
create trigger credit_account_terms_frozen
  before update or delete on public.credit_account_terms
  for each row execute function internal.credit_account_terms_frozen();

drop trigger if exists credit_account_terms_frozen_truncate on public.credit_account_terms;
create trigger credit_account_terms_frozen_truncate
  before truncate on public.credit_account_terms
  for each statement execute function internal.credit_account_terms_frozen();

-- The signed texts are legal record: admin_reset_database keeps them.
insert into public.admin_reset_preserve (table_name, reason) values
  ('credit_account_terms', 'MESITA-5709: the Credit Account texts places signed are legal record, not operational data.')
on conflict (table_name) do nothing;

insert into public.credit_account_terms (version, text, sha256, created_by)
select v.version, v.text, encode(sha256(convert_to(v.text, 'UTF8')), 'hex'), 'MESITA-5709'
  from (values
    ('package-2026-12', $terms$Mesita credits agreement (version package-2026-12).

1. Offers. Mesita sets one package of offers for every place on Mesita, within these ceilings: any voucher bonus at most +50%, cashback at most 10%. A change applies to vouchers bought after it, never to credit guests already hold. You turn each offer on or off.

2. Your guests' credit is your debt. Credit guests buy here is owed by your place. You honour it for in-person visits here, at its full value, and it never expires. You pay the bonus in food: guests spend their credit here.

3. Credit lines. You sell credit only up to the total of your approved credit lines. You request a line once your Stripe account takes payments; each line states its own terms and Mesita's fee range, and you sign it when you send it.

4. Payments. Guests pay through your Stripe account. Refunds and card disputes are carried by it.

5. Currency. Your credits run in your place's currency, fixed when you sign.

6. Ending. You can turn offers off at any time. Credit already sold stays owed and honoured.$terms$)
  ) as v(version, text)
on conflict (version) do nothing;

-- ── Post-flight ─────────────────────────────────────────────────────────────
do $check$
begin
  if (select sha256 from public.credit_account_terms where version = 'package-2026-12')
       is distinct from 'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b' then
    raise exception 'MESITA-5709: package-2026-12 is not byte for byte the text places signed';
  end if;
  if exists (select 1 from public.loyalty_cards_contracts c
              where c.terms_version = 'package-2026-12'
                and c.text_sha256 is distinct from 'e5c38b5bb5ab967ec9f1b0d2ed5110b216372e4e747b2e98e6a2d549a0ccfd9b') then
    raise exception 'MESITA-5709: a package-2026-12 signature carries another sha256';
  end if;
end $check$;
