-- MESITA-6172 — the saved-locations cap of 8 holds under concurrent saves.
--
-- consumer-location-save counted the guest's rows, then wrote: two saves of
-- two new pins at the same moment both read 7 and both wrote, leaving 9. The
-- cap now lives where the rows do: a BEFORE INSERT trigger takes a
-- transaction-scoped advisory lock keyed by the guest (so two inserts for one
-- guest run one after the other), and refuses the 9th pin with SQLSTATE 54000
-- (program_limit_exceeded). The Edge Function answers that code as 409 full.
--
-- An upsert of an id the guest already holds passes (INSERT ... ON CONFLICT
-- fires this trigger for the proposed row before the conflict is resolved, and
-- that write is an update, not a new pin). Rows already over 8 are left alone;
-- only new pins are refused.
--
-- Additive and idempotent: one function (create or replace) and one trigger
-- (drop if exists, then create). No row is touched.

create or replace function internal.saved_locations_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('saved_locations:' || new.consumer_id::text, 0));
  if exists (
    select 1 from public.saved_locations s
    where s.consumer_id = new.consumer_id and s.id = new.id
  ) then
    return new;
  end if;
  if (select count(*) from public.saved_locations s where s.consumer_id = new.consumer_id) >= 8 then
    raise exception 'saved_locations_full' using errcode = '54000';
  end if;
  return new;
end;
$$;

revoke all on function internal.saved_locations_cap() from public, anon, authenticated;

drop trigger if exists saved_locations_cap on public.saved_locations;
create trigger saved_locations_cap
  before insert on public.saved_locations
  for each row execute function internal.saved_locations_cap();
