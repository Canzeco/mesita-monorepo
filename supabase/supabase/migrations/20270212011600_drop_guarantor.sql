-- MESITA-8241 (Pato, 2027-01-02: "remove guarantor"): step two of two. The empty
-- table of the guarantor, its evidence function, the column that asked for one
-- and the SQL functions only the five retired Edge Functions called are
-- dropped. Step one (20270212011500, MESITA-8238) is live and nothing on main
-- reads them.
--
-- A signature is legal evidence: this counts again, with the table locked, and
-- stops whole if it finds a row or a text that asks for a guarantor.
--
-- Retired Edge Functions the cleanup has not deleted yet do call these
-- functions and answer an error from here until it does. No link was ever
-- made, so nobody holds an address that reaches them.
--
-- Rollback: none needed for data, there is none. The shapes are in
-- 20270202700000, 20270203400000 and 20270205150000.

begin;

set local lock_timeout = '5s';

lock table public.commerce_guarantors, public.credit_account_terms in access exclusive mode;

do $gate$
begin
  if exists (select 1 from public.commerce_guarantors) then
    raise exception 'MESITA-8241: commerce_guarantors holds a row; a signature is legal evidence, nothing was dropped';
  end if;
  if exists (select 1 from public.credit_account_terms where requires_guarantor) then
    raise exception 'MESITA-8241: a stored text requires a guarantor; nothing was dropped';
  end if;
end;
$gate$;

drop function public.commerce_guarantor_state(uuid);
drop function public.commerce_guarantor_invite(uuid, uuid, text, text);
drop function public.commerce_guarantor_link(text);
drop function public.commerce_guarantor_sign(text, uuid, text, text, text, text, text);
drop function public.commerce_guarantor_account(uuid, uuid, text);
drop function internal.commerce_account_guarantor(uuid);
drop function internal.commerce_guarantor_ok(uuid);
drop function internal.commerce_guarantor_missing(uuid);
drop function internal.commerce_guarantors_evidence(uuid);
-- The live signature under the live text: only the functions above read it.
drop function internal.commerce_account_contract(uuid);

-- Takes its guard and its two refuse triggers with it, never CASCADE.
drop table public.commerce_guarantors;
drop function internal.commerce_guarantors_guard();

alter table public.credit_account_terms
  drop constraint credit_account_terms_no_guarantor,
  drop column requires_guarantor;

do $check$
declare
  v_left text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_left
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'internal') and p.prokind <> 'a'
     and p.prosrc ~* 'guarantor|commerce_account_contract';
  if v_left is not null then
    raise exception 'MESITA-8241: still reads a guarantor: %', v_left;
  end if;
end;
$check$;

commit;
