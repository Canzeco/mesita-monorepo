-- MESITA-5897 (Genesis, follow-up of MESITA-5767) — the 50-code cap holds
-- under load, and the owner's list counts every code's bills in one read.
--
-- 1. waiter_code_save counts a place's active codes itself, under a lock held
--    per place, and refuses `too_many` when the save would leave more than 50.
--    Before, business-waiter-code-save counted before calling it, outside any
--    lock, so two creates at once could both see 49 and leave 51. Now every
--    save of one place waits for the one before it (pg_advisory_xact_lock on
--    the place, released at commit), so the count each sees is the true one.
--    Same signature, same answers, one more refusal: the Edge Function that
--    runs today keeps working while the new one deploys.
--
-- 2. waiter_code_bills(place, ids, since): the bills each of the given codes
--    handled since a time, as one jsonb object {code id: count}. The list
--    sent one head count per code (up to 200 requests a call); it now sends
--    this one. One jsonb value, so PostgREST's row cap never cuts it.
--
-- Additive and safe to run again: create or replace of one function with its
-- signature unchanged, and one new function. No table changes.
-- Rollback: re-run waiter_code_save from 20270126090600_place_waiter_codes.sql
-- and drop waiter_code_bills.

create or replace function public.waiter_code_save(
  p_place_id uuid, p_id uuid, p_name text, p_code_hash text, p_disabled boolean, p_by uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.place_waiter_codes;
  v_name text := btrim(p_name);
  v_outcome text;
  -- Active codes a place may hold (WAITER_CODES_MAX in _shared/business/waiter-codes.ts).
  v_max constant integer := 50;
  v_adds boolean;
begin
  if p_name is not null or p_id is null then
    if coalesce(v_name, '') = '' then
      return jsonb_build_object('ok', false, 'code', 'name_required');
    end if;
    if char_length(v_name) > 40 then
      return jsonb_build_object('ok', false, 'code', 'name_too_long');
    end if;
  end if;
  if (p_id is null and p_code_hash is null)
     or (p_code_hash is not null and p_code_hash !~ '^[0-9a-f]{64}$') then
    return jsonb_build_object('ok', false, 'code', 'code_required');
  end if;

  -- One save of a place at a time, always taken before the row lock, so two
  -- saves never wait on each other in opposite orders.
  perform pg_advisory_xact_lock(hashtextextended('waiter_code_save:' || p_place_id::text, 0));

  begin
    if p_id is null then
      if not exists (select 1 from public.places where id = p_place_id) then
        return jsonb_build_object('ok', false, 'code', 'gone');
      end if;
      v_adds := p_disabled is not true;
    else
      select * into w from public.place_waiter_codes
       where id = p_id and place_id = p_place_id for update;
      if not found then
        return jsonb_build_object('ok', false, 'code', 'gone');
      end if;
      v_adds := w.disabled_at is not null and p_disabled is false;
    end if;

    if v_adds and (select count(*) from public.place_waiter_codes
                    where place_id = p_place_id and disabled_at is null) >= v_max then
      return jsonb_build_object('ok', false, 'code', 'too_many', 'max', v_max);
    end if;

    if p_id is null then
      insert into public.place_waiter_codes (place_id, name, code_hash, disabled_at, created_by)
      values (p_place_id, v_name, p_code_hash, case when p_disabled then now() end, p_by)
      returning * into w;
      v_outcome := 'created';
    else
      update public.place_waiter_codes
         set name = coalesce(v_name, name),
             code_hash = coalesce(p_code_hash, code_hash),
             disabled_at = case when p_disabled is null then disabled_at
                                when p_disabled then coalesce(disabled_at, now()) end
       where id = w.id
      returning * into w;
      v_outcome := 'saved';
    end if;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'code_taken');
  end;

  return jsonb_build_object('ok', true, 'outcome', v_outcome, 'id', w.id, 'name', w.name,
                            'disabled', w.disabled_at is not null);
end;
$$;

revoke all on function public.waiter_code_save(uuid, uuid, text, text, boolean, uuid) from public, anon, authenticated;
grant execute on function public.waiter_code_save(uuid, uuid, text, text, boolean, uuid) to service_role;

comment on function public.waiter_code_save(uuid, uuid, text, text, boolean, uuid) is
  'MESITA-5710/5897: create, rename, disable, re-enable or re-key one waiter code. One save per place at a time (advisory lock); refuses too_many when it would leave more than 50 active codes. EF-only.';

-- ── The bills each code handled ─────────────────────────────────────────────
-- Only codes of the place, only bills of the place, counted since p_since.
-- A code with no bill is absent from the object: the caller reads it as 0.

create or replace function public.waiter_code_bills(p_place_id uuid, p_ids uuid[], p_since timestamptz)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(jsonb_object_agg(s.waiter_code_id, s.n), '{}'::jsonb)
    from (select b.waiter_code_id, count(*) as n
            from public.pay_bills b
           where b.place_id = p_place_id
             and b.waiter_code_id = any (p_ids)
             and b.created_at >= p_since
           group by b.waiter_code_id) s;
$$;

revoke all on function public.waiter_code_bills(uuid, uuid[], timestamptz) from public, anon, authenticated;
grant execute on function public.waiter_code_bills(uuid, uuid[], timestamptz) to service_role;

comment on function public.waiter_code_bills(uuid, uuid[], timestamptz) is
  'MESITA-5897: {waiter code id: bills since p_since} for the given codes of one place, in one read; a code with none is absent. EF-only.';
