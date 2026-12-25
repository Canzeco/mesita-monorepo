-- MESITA-7706 — the phones that hold an Apple Wallet pass of a Rewards card.
--
-- Apple Wallet registers each phone with Mesita's web service when a pass is
-- added, and unregisters it when the pass is removed. A row here is one
-- phone holding one card's pass: when the card changes, Mesita pushes to
-- `push_token` and the phone fetches the new pass.
--
-- The pass's own secret, the token Wallet sends as "Authorization: ApplePass",
-- is NOT stored, in clear or hashed: like the card's code it is made again
-- from the card's row and a server key (passAuthToken in
-- _shared/rewards/card-code.ts) and compared in constant time. What is kept
-- is `code_epoch`, the epoch of the token the phone registered with. When
-- Mesita ends a card's code (reward_memberships.code_epoch moves), every pass
-- made before stops being listed and pushed, with no row to hunt down.
--
-- RLS on and no policy: no client reads or writes it. The two functions are
-- the only writers, and only the service role may call them.
--
-- UNDO: drop function public.reward_pass_device_register(text, uuid, text);
--       drop function public.reward_pass_device_unregister(text, uuid);
--       drop table public.reward_pass_devices;
-- What is lost: which phones hold a pass. Their passes stay in Wallet and stop
-- updating by themselves until the guest adds the card again.

create table public.reward_pass_devices (
  device_id text not null check (device_id ~ '^[A-Za-z0-9._-]{8,128}$'),
  membership_id uuid not null references public.reward_memberships (id) on delete cascade,
  push_token text not null check (push_token ~ '^[0-9A-Fa-f]{16,200}$'),
  code_epoch integer not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (device_id, membership_id)
);
comment on table public.reward_pass_devices is
  'MESITA-7706: one row per phone holding an Apple Wallet pass of one Rewards card. device_id is Apple''s device library identifier, push_token where to tell that phone the pass changed, code_epoch the card''s code epoch the pass was made under (a pass from an older epoch is dead). The pass''s auth token is never stored. Written only by reward_pass_device_register and reward_pass_device_unregister. Service role only.';

create index reward_pass_devices_membership_idx on public.reward_pass_devices (membership_id);

alter table public.reward_pass_devices enable row level security;
revoke all on table public.reward_pass_devices from public, anon, authenticated;
grant all on table public.reward_pass_devices to service_role;

create function public.reward_pass_device_register(p_device_id text, p_membership_id uuid, p_push_token text)
 returns text
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_epoch integer;
  v_new boolean;
begin
  select code_epoch into v_epoch from public.reward_memberships where id = p_membership_id;
  if not found then
    return 'no_card';
  end if;
  insert into public.reward_pass_devices as d (device_id, membership_id, push_token, code_epoch, created_at, updated_at)
  values (p_device_id, p_membership_id, p_push_token, v_epoch, clock_timestamp(), clock_timestamp())
  on conflict (device_id, membership_id) do update
     set push_token = excluded.push_token, code_epoch = excluded.code_epoch, updated_at = clock_timestamp()
  returning (xmax = 0) into v_new;
  -- A card lives in a few wallets, never in hundreds: the ten newest stay.
  delete from public.reward_pass_devices
   where membership_id = p_membership_id
     and device_id in (
       select device_id from public.reward_pass_devices
        where membership_id = p_membership_id
        order by updated_at desc, device_id
        offset 10);
  return case when v_new then 'created' else 'kept' end;
end;
$function$;
revoke all on function public.reward_pass_device_register(text, uuid, text) from public, anon, authenticated;
grant execute on function public.reward_pass_device_register(text, uuid, text) to service_role;
comment on function public.reward_pass_device_register(text, uuid, text) is
  'MESITA-7706: one phone now holds this card''s Apple Wallet pass. Answers created the first time and kept after (the push token is refreshed), no_card for a card that is not there. The row takes the card''s code epoch as it is now. A card keeps its ten newest phones. The caller has already checked the pass''s token. Service role only.';

create function public.reward_pass_device_unregister(p_device_id text, p_membership_id uuid)
 returns boolean
 language sql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  with gone as (
    delete from public.reward_pass_devices
     where device_id = p_device_id and membership_id = p_membership_id
    returning 1
  )
  select exists (select 1 from gone);
$function$;
revoke all on function public.reward_pass_device_unregister(text, uuid) from public, anon, authenticated;
grant execute on function public.reward_pass_device_unregister(text, uuid) to service_role;
comment on function public.reward_pass_device_unregister(text, uuid) is
  'MESITA-7706: this phone no longer holds this card''s pass. Removes that one row and no other: the same phone''s other cards and the card''s other phones stay. True when a row went. Service role only.';
