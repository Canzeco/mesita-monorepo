-- MESITA-6197 — a signed credit line and a signed Credit Account agreement
-- survive a place delete.
--
-- place_credit_lines and loyalty_cards_contracts held place_id as
-- ON DELETE CASCADE: deleting a place (a service-role delete, a manual
-- cleanup) silently erased the signed legal record with it. Now:
--   * both place_id foreign keys are ON DELETE RESTRICT, so a place with a
--     signature cannot be deleted at all;
--   * a BEFORE DELETE row trigger and a BEFORE TRUNCATE statement trigger on
--     each table raise, unless the setting mesita.reset is 'on'. That is the
--     same switch admin_reset_database already turns on around its wipe
--     (MESITA-5964, 20270126095000_wallet_entries_refuse_delete.sql), so the
--     reset still empties the tables and nothing else may.
--
-- The flag guards against mistakes, not against a database owner. A one-off
-- cleanup that must delete a signature says so in its own transaction:
-- select set_config('mesita.reset', 'on', true); before the delete, and
-- deletes the lines and contracts before the place (RESTRICT is not a flag).
--
-- Actor columns (decision, MESITA-6197): signed_by, decided_by and ended_by
-- on place_credit_lines and signed_by, ended_by on loyalty_cards_contracts
-- stay free uuids next to an email snapshot where one exists. A signature is
-- legal record and outlives the account that signed it; a foreign key to
-- auth.users would either block deleting the user or null the signer. The
-- column comments below say so.
--
-- Additive and idempotent. No row is touched; no existing path deletes either
-- table (grep of migrations and functions), so no live path breaks.
--
-- Rollback: drop the four triggers and internal.signed_agreements_refuse_delete();
--           re-add both foreign keys with ON DELETE CASCADE.

create or replace function internal.signed_agreements_refuse_delete()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if pg_catalog.current_setting('mesita.reset', true) = 'on' then
    if tg_level = 'ROW' then
      return old;
    end if;
    return null;
  end if;
  raise exception '% is a signed legal record: % refused (MESITA-6197). Nothing deletes a signature; a delete needs mesita.reset on, which admin_reset_database sets for its wipe.', tg_table_name, tg_op
    using errcode = '55000';
end;
$function$;
revoke all on function internal.signed_agreements_refuse_delete() from public, anon, authenticated;
comment on function internal.signed_agreements_refuse_delete() is
  'MESITA-6197: refuses DELETE (row) and TRUNCATE (statement) on place_credit_lines and loyalty_cards_contracts unless mesita.reset is on, which admin_reset_database sets with set_config around its truncate only.';

drop trigger if exists place_credit_lines_refuse_delete on public.place_credit_lines;
create trigger place_credit_lines_refuse_delete
  before delete on public.place_credit_lines
  for each row execute function internal.signed_agreements_refuse_delete();
drop trigger if exists place_credit_lines_refuse_truncate on public.place_credit_lines;
create trigger place_credit_lines_refuse_truncate
  before truncate on public.place_credit_lines
  for each statement execute function internal.signed_agreements_refuse_delete();

drop trigger if exists loyalty_cards_contracts_refuse_delete on public.loyalty_cards_contracts;
create trigger loyalty_cards_contracts_refuse_delete
  before delete on public.loyalty_cards_contracts
  for each row execute function internal.signed_agreements_refuse_delete();
drop trigger if exists loyalty_cards_contracts_refuse_truncate on public.loyalty_cards_contracts;
create trigger loyalty_cards_contracts_refuse_truncate
  before truncate on public.loyalty_cards_contracts
  for each statement execute function internal.signed_agreements_refuse_delete();

-- MESITA-6195 (20270126100800) put the same refusal on loyalty_cards_contracts
-- through its own function; the trigger above now runs the shared one, so the
-- first function has no caller left.
drop function if exists internal.loyalty_cards_contracts_refuse_delete();

-- contract-drop-ok: no function of main deletes a place; the only delete paths are a manual cleanup and admin_reset_database, whose one truncate empties both tables with the places
alter table public.place_credit_lines
  drop constraint if exists place_credit_lines_place_id_fkey,
  add constraint place_credit_lines_place_id_fkey
    foreign key (place_id) references public.places (id) on delete restrict;

-- contract-drop-ok: no function of main deletes a place; the only delete paths are a manual cleanup and admin_reset_database, whose one truncate empties both tables with the places
alter table public.loyalty_cards_contracts
  drop constraint if exists loyalty_cards_contracts_place_id_fkey,
  add constraint loyalty_cards_contracts_place_id_fkey
    foreign key (place_id) references public.places (id) on delete restrict;

comment on column public.place_credit_lines.signed_by is
  'MESITA-6197: who signed, a plain uuid with no foreign key on purpose: the signed record outlives the account. signed_by_email is the snapshot that stays readable.';
comment on column public.place_credit_lines.decided_by is
  'MESITA-6197: the admin who approved or rejected, a plain uuid with no foreign key on purpose: the legal record outlives the account.';
comment on column public.place_credit_lines.ended_by is
  'MESITA-6197: the admin who ended the line, a plain uuid with no foreign key on purpose: the legal record outlives the account.';
comment on column public.loyalty_cards_contracts.signed_by is
  'MESITA-6197: who signed, a plain uuid with no foreign key on purpose: the signed record outlives the account. signed_by_email is the snapshot that stays readable.';
comment on column public.loyalty_cards_contracts.ended_by is
  'MESITA-6197: who ended the agreement, a plain uuid with no foreign key on purpose: the legal record outlives the account.';
