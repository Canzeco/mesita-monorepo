-- MESITA-5233 — The Instagram photo is a permission, off by default. Pato,
-- 2026-11-29: "JUST ASK FOR THE INSTAGRAM. DON'T SCRAPE ANYTHING YET … unless
-- when you add the instagram, you explicitly toggle yes … that must be a
-- permission. don't sync followers."
--
-- 1. consumers.use_instagram_photo defaults to false and every row is set to
--    false: the old default (MESITA-2585, opt-out) was never a yes on a screen.
--    No stored photo is touched.
-- 2. A changed or removed handle also resets the yes (trigger), so a yes never
--    carries over to another account.
-- 3. When a guest proves a handle another guest held, that other guest loses
--    the yes and an Instagram-copied picture with the handle.
--
-- Rollback: 20261021070000's default; 20261124150000's trigger;
-- 20261125060000's consumer_instagram_prove.

alter table public.consumers alter column use_instagram_photo set default false;
update public.consumers set use_instagram_photo = false where use_instagram_photo;

comment on column public.consumers.use_instagram_photo is
  'MESITA-5233: the guest''s yes to copy their Instagram profile picture when they verify by DM. Default false; reset when the handle changes. Turning it off never removes the current picture (MESITA-4349).';

create or replace function public.consumers_instagram_reset()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.instagram_handle is distinct from old.instagram_handle then
    new.instagram_proved_at := null;
    new.instagram_vip_status := null;
    new.instagram_vip_checked_at := null;
    -- MESITA-5233: a yes to copy the photo belongs to one account.
    new.use_instagram_photo := false;
    delete from public.consumer_instagram_claims where consumer_id = new.id;
  end if;
  if new.instagram_handle is not null
     and new.instagram_handle_shown is true
     and new.instagram_proved_at is null
     and (new.instagram_handle is distinct from old.instagram_handle
          or old.instagram_handle_shown is distinct from true)
     and exists (
       select 1 from public.consumers o
        where o.instagram_handle = new.instagram_handle
          and o.instagram_proved_at is not null
          and o.deleted_at is null
          and o.id <> new.id
     ) then
    raise exception 'handle_proved_elsewhere';
  end if;
  return new;
end;
$$;

create or replace function public.consumer_instagram_prove(
  p_code text,
  p_handle text,
  p_followers integer default null,
  p_private boolean default null
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_consumer uuid;
  v_claim public.consumer_instagram_claims;
begin
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  select consumer_id into v_consumer from public.consumer_instagram_claims where code = p_code;
  if not found then
    return 'unknown';
  end if;
  -- The guest row first, as a handle change takes them.
  perform 1 from public.consumers where id = v_consumer for update;
  select * into v_claim from public.consumer_instagram_claims where code = p_code for update;
  if not found then
    return 'unknown';
  end if;
  if v_claim.created_at < now() - interval '15 minutes' then
    return 'expired';
  end if;
  if v_claim.handle <> p_handle then
    update public.consumer_instagram_claims set failed_reason = 'wrong_account' where code = p_code;
    return 'wrong_account';
  end if;

  update public.consumers
     set instagram_handle = null,
         instagram_verified_at = null,
         instagram_handle_shown = null,
         instagram_followers_count = null,
         instagram_synced_at = null,
         -- MESITA-5233: the yes and an Instagram copy belonged to that account.
         use_instagram_photo = false,
         avatar_url = case
           when avatar_url ilike '%/consumer-avatars/' || id::text || '/instagram-%' then null
           else avatar_url
         end
   where instagram_handle = p_handle
     and id <> v_consumer;

  update public.consumers
     set instagram_proved_at = now(),
         instagram_followers_count = case when v_claim.vip_check then p_followers else instagram_followers_count end,
         instagram_vip_status = case
           when not v_claim.vip_check then instagram_vip_status
           when p_followers is null then 'unconfirmed'
           when p_followers <= 5000 then 'not_enough'
           when p_private is null then 'unconfirmed'
           when p_private then 'not_public'
           else 'eligible'
         end,
         instagram_vip_checked_at = case when v_claim.vip_check then now() else instagram_vip_checked_at end
   where id = v_consumer
     and instagram_handle = p_handle
     and deleted_at is null;
  if not found then
    return 'unknown';
  end if;
  delete from public.consumer_instagram_claims where code = p_code;
  return 'verified';
end;
$$;
