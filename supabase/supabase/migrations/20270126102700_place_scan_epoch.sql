-- MESITA-6209 (from MESITA-6165, P3-be-money-21) — the owner can revoke every
-- waiter scan token of a place.
--
-- The waiter's scan token (service-sign-in, _shared/bills/scan-token.ts) lives
-- three hours and was checked by its MAC alone, so a lost or shared phone kept
-- working until it ran out. The token now carries the place's scan epoch, and
-- every waiter call is refused when the token's epoch is not the place's
-- current one. place_scan_epoch_bump(place) adds one: every token minted
-- before it stops working at once, the waiters scan the guest's QR again.
--
-- A place with no row is at epoch 0, so nothing changes for a place until its
-- owner bumps it. EF-only: RLS on, no policy, no client grant.
--
-- Additive and safe to run again: one new table, one new function.
-- Rollback: drop the function, then the table.

create table if not exists public.place_scan_epochs (
  place_id uuid primary key references public.places (id) on delete cascade,
  epoch integer not null default 0 check (epoch >= 0),
  bumped_at timestamptz not null default now(),
  bumped_by uuid
);

comment on table public.place_scan_epochs is
  'MESITA-6209: a place''s waiter scan-token epoch. A token carries the epoch it was minted at and works only while it equals this row (no row = 0); the owner bumping it revokes every token of the place. EF-only.';
comment on column public.place_scan_epochs.epoch is
  'MESITA-6209: the current epoch; place_scan_epoch_bump adds one.';

alter table public.place_scan_epochs enable row level security;
revoke all on table public.place_scan_epochs from public, anon, authenticated;
grant all on table public.place_scan_epochs to service_role;

-- One statement, so two bumps at once both count: 1 then 2, never 1 twice.
create or replace function public.place_scan_epoch_bump(p_place_id uuid, p_by uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_epoch integer;
begin
  if not exists (select 1 from public.places where id = p_place_id) then
    return null;
  end if;
  insert into public.place_scan_epochs as e (place_id, epoch, bumped_at, bumped_by)
  values (p_place_id, 1, now(), p_by)
  on conflict (place_id) do update
    set epoch = e.epoch + 1, bumped_at = now(), bumped_by = p_by
  returning e.epoch into v_epoch;
  return v_epoch;
end;
$$;

comment on function public.place_scan_epoch_bump(uuid, uuid) is
  'MESITA-6209: adds one to the place''s scan epoch (creating it at 1) and answers the new epoch; null when the place is gone. Revokes every waiter scan token of the place. Service role only.';

revoke all on function public.place_scan_epoch_bump(uuid, uuid) from public, anon, authenticated;
grant execute on function public.place_scan_epoch_bump(uuid, uuid) to service_role;
