-- MESITA-5851 — the sweep's idle-claim release is one bounded statement, and
-- a guarded write can ask for the same instant.
--
--   · reservation_release_idle_claims(p_limit, p_in_flight): the reservations
--     that still hold claimed_at while none of their calls is dialing or on
--     the line get claimed_at null. At most p_limit per call, oldest claim
--     first. Each ticket is locked (a ticket another writer holds is skipped
--     and taken by the next sweep) and checked again under the lock, so a
--     claim made since the read is left alone. p_in_flight is
--     {"<call kind>": ["<status>", …]}: the edge function's IN_FLIGHT, so the
--     rule lives in one place. Returns the released ids.
--   · A release does not stamp updated_at: nothing the guest sees changed.
--     reservations_set_updated_at is the same trigger with a WHEN: it skips
--     a row only while the transaction-local setting mesita.keep_updated_at
--     is 'on', which only reservation_release_idle_claims sets. Every other
--     write stamps updated_at as before.
--   · reservation_guard_holds learns `at`: the same instant, null only equal
--     to null. The sweep's expireParkedOutOfTime guards on the
--     next_attempt_at it read; a timestamp read back through the API need not
--     be spelled as to_jsonb spells it, so `eq` on its text could fail a
--     ticket that did not move. An op the function does not know answers
--     false, so an edge function deployed before this migration only skips
--     the write.
--
-- Additive and idempotent: create or replace, the trigger dropped and made
-- again in the same statement list. No row changes.

create or replace function public.reservation_guard_holds(p_doc jsonb, p_op text, p_col text, p_v jsonb)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case p_op
    when 'eq' then coalesce(p_doc -> p_col, 'null'::jsonb) = p_v
    when 'neq' then coalesce(p_doc -> p_col, 'null'::jsonb) <> p_v
    when 'in' then p_v @> jsonb_build_array(coalesce(p_doc -> p_col, 'null'::jsonb))
    when 'not_in' then not (p_v @> jsonb_build_array(coalesce(p_doc -> p_col, 'null'::jsonb)))
    when 'is_null' then coalesce(p_doc -> p_col, 'null'::jsonb) = 'null'::jsonb
    when 'not_null' then coalesce(p_doc -> p_col, 'null'::jsonb) <> 'null'::jsonb
    when 'lt' then (p_doc ->> p_col)::timestamptz < (p_v #>> '{}')::timestamptz
    when 'lte' then (p_doc ->> p_col)::timestamptz <= (p_v #>> '{}')::timestamptz
    when 'at' then
      case
        when coalesce(p_doc -> p_col, 'null'::jsonb) = 'null'::jsonb
          or coalesce(p_v, 'null'::jsonb) = 'null'::jsonb
        then coalesce(p_doc -> p_col, 'null'::jsonb) = coalesce(p_v, 'null'::jsonb)
        else coalesce((p_doc ->> p_col)::timestamptz = (p_v #>> '{}')::timestamptz, false)
      end
    else false
  end
$$;

drop trigger if exists reservations_set_updated_at on public.reservations;
create trigger reservations_set_updated_at
  before update on public.reservations
  for each row
  when (current_setting('mesita.keep_updated_at', true) is distinct from 'on')
  execute function internal.set_updated_at();

create or replace function public.reservation_release_idle_claims(p_limit integer, p_in_flight jsonb)
returns setof uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  perform set_config('mesita.keep_updated_at', 'on', true);
  for v_id in
    select r.id
      from reservations r
     where r.claimed_at is not null
       and not exists (
         select 1 from reservation_calls c
          where c.reservation_id = r.id
            and coalesce(p_in_flight -> c.kind, '[]'::jsonb) ? c.status)
     order by r.claimed_at asc, r.id
     limit greatest(coalesce(p_limit, 0), 0)
  loop
    perform 1 from reservations r where r.id = v_id and r.claimed_at is not null for update skip locked;
    continue when not found;
    -- Under the lock: a claim made since the read is left alone.
    continue when exists (
      select 1 from reservation_calls c
       where c.reservation_id = v_id
         and coalesce(p_in_flight -> c.kind, '[]'::jsonb) ? c.status);
    update reservations set claimed_at = null where id = v_id;
    return next v_id;
  end loop;
  perform set_config('mesita.keep_updated_at', 'off', true);
  return;
end;
$$;

revoke all on function public.reservation_release_idle_claims(integer, jsonb) from public, anon, authenticated;
grant execute on function public.reservation_release_idle_claims(integer, jsonb) to service_role;
