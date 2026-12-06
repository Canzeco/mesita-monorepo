-- MESITA-6195 (Super Audit P3-db-integrity-1, P2-db-integrity-2, the
-- place_creation_payments half of P3-db-integrity-2) — a signed record
-- outlives the place and the guest it names.
--
--   loyalty_cards_contracts  the signed Credits agreement of a place. Its
--                            place_id was ON DELETE CASCADE, so deleting a
--                            place deleted the signature, and a plain DELETE
--                            on the table was allowed. Now ON DELETE RESTRICT
--                            plus a BEFORE DELETE row trigger that refuses,
--                            unless mesita.reset is on (admin_reset_database
--                            sets it around its truncate, MESITA-5964; a
--                            TRUNCATE fires no row trigger anyway).
--   place_credit_lines       the place's signed credit lines. place_id was
--                            ON DELETE CASCADE; now RESTRICT, like
--                            wallet_entries and wallet_payments.
--   place_creation_payments  consumer_id was RESTRICT, so a guest with one
--                            payment could not be deleted, while the guest's
--                            other money rows (wallet_purchases,
--                            wallet_payments, premier_refill_purchases,
--                            wallet_dispute_holds) are kept with no owner.
--                            Now ON DELETE SET NULL, and the column is
--                            nullable.
--
-- No row is touched. Idempotent: each constraint is dropped if present and
-- added again; the function is create-or-replace; the trigger is dropped if
-- present and created again. Existing rows already satisfy every new
-- constraint (RESTRICT and SET NULL add no condition on the stored values).
--
-- Rollback: put the three constraints back as they were (loyalty and credit
-- lines place_id ON DELETE CASCADE, place_creation_payments consumer_id NOT
-- NULL ON DELETE RESTRICT) and drop trigger loyalty_cards_contracts_refuse_delete.

-- ── 1. Signed agreements ────────────────────────────────────────────────────
alter table public.loyalty_cards_contracts
  drop constraint if exists loyalty_cards_contracts_place_id_fkey;
alter table public.loyalty_cards_contracts
  add constraint loyalty_cards_contracts_place_id_fkey
  foreign key (place_id) references public.places (id) on delete restrict;

create or replace function internal.loyalty_cards_contracts_refuse_delete()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
begin
  if pg_catalog.current_setting('mesita.reset', true) = 'on' then
    return old;
  end if;
  raise exception 'loyalty_cards_contracts is a signed record: DELETE refused (MESITA-6195). End the agreement instead; a delete needs mesita.reset on, which admin_reset_database sets for its wipe.'
    using errcode = '55000';
end;
$function$;
revoke all on function internal.loyalty_cards_contracts_refuse_delete() from public, anon, authenticated;
comment on function internal.loyalty_cards_contracts_refuse_delete() is
  'MESITA-6195: refuses DELETE on loyalty_cards_contracts unless mesita.reset is on, which admin_reset_database sets with set_config around its truncate only.';

drop trigger if exists loyalty_cards_contracts_refuse_delete on public.loyalty_cards_contracts;
create trigger loyalty_cards_contracts_refuse_delete
  before delete on public.loyalty_cards_contracts
  for each row execute function internal.loyalty_cards_contracts_refuse_delete();

-- ── 2. Signed credit lines ──────────────────────────────────────────────────
alter table public.place_credit_lines
  drop constraint if exists place_credit_lines_place_id_fkey;
alter table public.place_credit_lines
  add constraint place_credit_lines_place_id_fkey
  foreign key (place_id) references public.places (id) on delete restrict;

-- ── 3. Place-creation payments keep their row when the guest goes ──────────
alter table public.place_creation_payments
  alter column consumer_id drop not null;
alter table public.place_creation_payments
  drop constraint if exists place_creation_payments_consumer_id_fkey;
alter table public.place_creation_payments
  add constraint place_creation_payments_consumer_id_fkey
  foreign key (consumer_id) references public.consumers (id) on delete set null;

comment on column public.place_creation_payments.consumer_id is
  'Who paid. Null once the guest''s account is deleted: the payment row stays, like wallet_purchases and wallet_payments (MESITA-6195).';
