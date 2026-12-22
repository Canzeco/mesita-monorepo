-- MESITA-7712 — Every function that reads place_credit_lines knows the kind.
--
-- A line is standard (the balance limit) or special (Special capacity). A
-- function that reads the table, or the live lines, without saying which
-- kind it means would count Special capacity as balance limit, or the
-- reverse. So each reader either acts on a LINE's kind or is on the list
-- below with the reason it reads both kinds on purpose. A new reader fails
-- here until it does one of the two.
--
-- "Acts on a line's kind" is read from the body with its comments taken out,
-- so a remark never counts. It is one of: comparing a line's kind
-- (kind = p_kind, kind = 'standard', kind <> p_kind, case kind when
-- 'special'), calling the three-argument place_credit_lines_live, or an
-- insert into the table that names the kind column. A parameter called
-- p_kind alone is not enough, nor is `kind in (...)`: ledger entries have a
-- kind too.
--
-- What a failure here would cost: a place selling more of its own credit than
-- Mesita approved, because a new limit reader summed both capacities.

begin;

create extension if not exists pgtap with schema public;

select plan(3);

create temp table reads_both (fn text primary key, reason text not null);
insert into reads_both (fn, reason) values
  ('public.place_credit_limit_info', 'reads place_credit_lines_live(place, mode), the two-argument form: standard lines only'),
  ('public.place_credit_line_chain', 'reads place_credit_lines_live(place, mode), the two-argument form: standard lines only'),
  ('public.commerce_account_terminate', 'ending a Commerce account withdraws every waiting request and ends every line, of both kinds'),
  ('public.commerce_case_file', 'reads the company facts a request carried, whichever request it was'),
  ('public.place_currency_open', 'an approved line of either kind locks the place''s currency'),
  ('public.catalog_rank_lanes', 'Commerce is active with an accepted line of either kind; guests spend both by paying the bill'),
  ('public.map_rank_lanes', 'Commerce is active with an accepted line of either kind; guests spend both by paying the bill'),
  ('public.admin_reset_database', 'empties the table whole'),
  ('internal.commerce_accounts_backfill', 'one-off backfill of commerce_account_id, run before kinds existed');

create temp view readers as
  with bodies as (
    select n.nspname || '.' || p.proname as fn,
           regexp_replace(regexp_replace(p.prosrc, '/\*.*?\*/', '', 'g'), '--[^\n]*', '', 'g') as src
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'internal')
  )
  select b.fn,
         (b.src ~ $re$\ykind\s*=\s*(p_kind|'standard'|'special')$re$
          or b.src ~ $re$\ykind\s*<>\s*p_kind$re$
          or b.src ~ $re$\ykind\s+when\s+'(standard|special)'$re$
          or b.src ~ $re$place_credit_lines_live\([^)]*,[^)]*,[^)]*\)$re$
          or b.src ~ $re$insert\s+into\s+public\.place_credit_lines\s*\([^)]*\ykind\y$re$) as names_kind
    from bodies b
   where b.src ~ 'place_credit_lines';

select is_empty(
  $$select r.fn from readers r
     where not r.names_kind and r.fn not in (select fn from reads_both)
     order by 1$$,
  'every function that reads place_credit_lines acts on a line''s kind, or is listed with its reason');

-- The list holds nothing stale: an entry that no longer reads the table, or
-- that now names a kind, comes off it.
select is_empty(
  $$select b.fn from reads_both b
     where not exists (select 1 from readers r where r.fn = b.fn and not r.names_kind)
     order by 1$$,
  'every listed function still reads both kinds');

-- The readers that matter most name their kind.
select is_empty(
  $$select f from unnest(array[
      'public.place_credit_lines_live', 'public.place_special_limit', 'public.admin_decide_credit_line',
      'public.admin_grant_credit_line', 'public.admin_credit_lines', 'public.place_credit_line_accept',
      'internal.wallet_entry_link_lines']) f
     where not exists (select 1 from readers r where r.fn = f and r.names_kind)$$,
  'the limit, the decision, the grant, the list, going live and the ledger links all name the kind');

select * from finish();
rollback;
