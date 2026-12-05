-- MESITA-5710 (Genesis E1, point 3) — a place holds named waiter codes, and a
-- bill records which code handled it. Pato, 2026-12-04: the owner creates one
-- code per waiter and gives each code a custom name; the waiter enters their
-- code during the checkout; every visit ticket stores which code handled it;
-- wrong attempts are limited per checkout.
--
-- This reverses MESITA-5464 / MESITA-5467 (2026-12-03, "the scan is the key"),
-- which dropped place_waiters, waiter_code_try and the waiter columns. None of
-- those names comes back: the table is place_waiter_codes, the bill columns
-- are waiter_code_id and code_tries.
--
-- Schema only. No Edge Function and no screen reads any of this yet, so a live
-- checkout is unchanged: a bill that exists keeps waiter_code_id null and
-- code_tries 0, and nothing asks for a code until MESITA-5773.
--
-- The code itself is never stored. code_hash is a keyed hash (HMAC-SHA-256,
-- hex) the Edge Function makes with a key from its environment, so the table
-- alone cannot be searched for a code. How long a code is and what it is made
-- of is the Edge Function's (4 digits by default); the schema holds no length.
--
-- Additive and safe to run again: both new bill columns are nullable or have a
-- constant default, so pay_bills is not rewritten.
-- Rollback: drop the two functions, the two pay_bills columns, then the table.

-- ── The codes ───────────────────────────────────────────────────────────────

create table if not exists public.place_waiter_codes (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  name text not null check (name = btrim(name) and char_length(name) between 1 and 40),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  disabled_at timestamptz,
  created_by uuid,
  created_at timestamptz not null default now()
);

-- One active code per place and digits; a disabled code frees its digits.
create unique index if not exists place_waiter_codes_active_code
  on public.place_waiter_codes (place_id, code_hash) where disabled_at is null;
-- The owner's list: a place's codes, newest first.
create index if not exists place_waiter_codes_place_idx
  on public.place_waiter_codes (place_id, created_at desc);

comment on table public.place_waiter_codes is
  'MESITA-5710: a place''s waiter codes, one per waiter, each with the name the owner gave it. code_hash = keyed hash of the code; the code is never stored. Disabled, never deleted: a bill keeps naming its code. EF-only.';
comment on column public.place_waiter_codes.code_hash is
  'MESITA-5710: HMAC-SHA-256 (hex) of the code, keyed from the Edge Function''s environment. Unique per place among active codes.';
comment on column public.place_waiter_codes.disabled_at is
  'MESITA-5710: when the owner disabled the code; null while it works. A disabled code matches nothing and frees its digits.';

alter table public.place_waiter_codes enable row level security;
revoke all on table public.place_waiter_codes from public, anon, authenticated;
grant all on table public.place_waiter_codes to service_role;

-- ── The bill ────────────────────────────────────────────────────────────────

-- The ALTER needs pay_bills alone for a moment, and the live checkout polls it:
-- wait at most 20s for it, as the other pay_bills migrations do, and fail the
-- migration over queueing every bill read behind a long transaction.
do $lock$ begin
  perform set_config('lock_timeout', '20s', true);
end $lock$;

alter table public.pay_bills
  add column if not exists waiter_code_id uuid references public.place_waiter_codes (id),
  add column if not exists code_tries integer not null default 0 check (code_tries >= 0);

create index if not exists pay_bills_waiter_code_idx
  on public.pay_bills (waiter_code_id) where waiter_code_id is not null;

comment on column public.pay_bills.waiter_code_id is
  'MESITA-5710: the waiter code that handled this bill (waiter_code_check); null on a bill no code was entered on.';
comment on column public.pay_bills.code_tries is
  'MESITA-5710: wrong waiter codes entered on this bill; waiter_code_check answers locked at its limit.';

-- ── The owner saves a code ──────────────────────────────────────────────────
-- One row a call. p_id null creates (name and hash required). With p_id, a
-- null argument leaves that part as it is: p_name renames, p_disabled true
-- disables and false re-enables, p_code_hash gives the row new digits.
-- Refused: an empty or too long name, a hash that is not one, digits an active
-- code of the place already holds (code_taken; also on re-enabling into them).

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

  begin
    if p_id is null then
      if not exists (select 1 from public.places where id = p_place_id) then
        return jsonb_build_object('ok', false, 'code', 'gone');
      end if;
      insert into public.place_waiter_codes (place_id, name, code_hash, disabled_at, created_by)
      values (p_place_id, v_name, p_code_hash, case when p_disabled then now() end, p_by)
      returning * into w;
      v_outcome := 'created';
    else
      select * into w from public.place_waiter_codes
       where id = p_id and place_id = p_place_id for update;
      if not found then
        return jsonb_build_object('ok', false, 'code', 'gone');
      end if;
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

-- ── The waiter enters a code on a bill ──────────────────────────────────────
-- Under the guest's bill lock and the bill's row lock, the same order every
-- bill function takes them, so two checks of one bill run one after the other
-- and each sees the other's count.
--
--   ok, matched   the code is an active one of the bill's place: the bill
--                 keeps it (waiter_code_id) and the answer names the waiter
--   ok, already   the bill has a code; nothing is checked or counted
--   wrong_code    no active code of the place has these digits: code_tries
--                 goes up by one, tries_left says how many remain
--   locked        this wrong try was the last one, or the bill had already
--                 used them all: nothing is stamped, not even by the right
--                 code, and the caller ends the ticket
--   accepted · ended · gone · forbidden · bad_request   not a bill a code can
--                 be entered on; nothing is counted

create or replace function public.waiter_code_check(
  p_bill_id uuid, p_place_id uuid, p_code_hash text, p_max_tries integer, p_now timestamptz default now())
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  b public.pay_bills;
  w public.place_waiter_codes;
begin
  if p_max_tries is null or p_max_tries < 1 or p_code_hash is null or p_code_hash !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false, 'code', 'bad_request');
  end if;
  select * into b from public.pay_bills where id = p_bill_id;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;
  if b.place_id is distinct from p_place_id then return jsonb_build_object('ok', false, 'code', 'forbidden'); end if;

  perform public.pay_bill_lock(b.consumer_id);
  select * into b from public.pay_bills where id = p_bill_id for update;
  if not found then return jsonb_build_object('ok', false, 'code', 'gone'); end if;

  if b.waiter_code_id is not null then
    select * into w from public.place_waiter_codes where id = b.waiter_code_id;
    return jsonb_build_object('ok', true, 'outcome', 'already', 'waiter_code_id', w.id, 'name', w.name);
  end if;
  if b.status in ('accepted', 'paid') then return jsonb_build_object('ok', false, 'code', 'accepted'); end if;
  if b.status in ('cancelled', 'expired') or b.not_mine
     or b.ended_by is not null or b.left_by is not null or b.deadline_at <= p_now then
    return jsonb_build_object('ok', false, 'code', 'ended');
  end if;
  if b.code_tries >= p_max_tries then
    return jsonb_build_object('ok', false, 'code', 'locked', 'tries_left', 0);
  end if;

  select * into w from public.place_waiter_codes
   where place_id = b.place_id and code_hash = p_code_hash and disabled_at is null;
  if found then
    update public.pay_bills set waiter_code_id = w.id, updated_at = p_now where id = b.id;
    return jsonb_build_object('ok', true, 'outcome', 'matched', 'waiter_code_id', w.id, 'name', w.name);
  end if;

  update public.pay_bills set code_tries = code_tries + 1, updated_at = p_now
   where id = b.id returning * into b;
  if b.code_tries >= p_max_tries then
    return jsonb_build_object('ok', false, 'code', 'locked', 'tries_left', 0);
  end if;
  return jsonb_build_object('ok', false, 'code', 'wrong_code', 'tries_left', p_max_tries - b.code_tries);
end;
$$;

revoke all on function public.waiter_code_check(uuid, uuid, text, integer, timestamptz) from public, anon, authenticated;
grant execute on function public.waiter_code_check(uuid, uuid, text, integer, timestamptz) to service_role;
