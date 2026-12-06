-- MESITA-6264 — Privacy is two levels: Private or Public. Pato, 2026-12-06:
-- "its either private or public. Not private and public and public +
-- instagram. if its in public, everyone can see your instagram".
--
-- consumer_social_level is unchanged: a Public adult whose verified handle
-- may be shared (instagram_handle_shown) is the named level, the rest of
-- Public is first name, age and sex. What changes is who sets the flag: it
-- is no longer the guest's third choice but on by default. It stays false
-- only where it guards someone else's account: a handle another guest proved
-- (MESITA-4858, the consumer_instagram_reset trigger and set_handle below).
--
-- 1. A saved handle is shared unless its owner proved it on another account.
-- 2. Every handle saved today that may be shared is switched on.

-- ━━━ 1 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
create or replace function public.consumer_instagram_set_handle(
  p_consumer_id uuid, p_handle text, p_show boolean default null::boolean
)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_old text;
  v_show boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('instagram_handle:' || p_handle, 0));
  perform 1 from public.consumers where id = p_consumer_id and deleted_at is null for update;
  if not found then
    raise exception 'consumer_not_found';
  end if;
  select instagram_handle, instagram_handle_shown into v_old, v_show
    from public.consumer_instagram
   where consumer_id = p_consumer_id
   for update;
  -- MESITA-6264: shared by default; Private hides it through the level.
  v_show := coalesce(p_show, case when v_old = p_handle then v_show end, true);
  -- Its owner verified it on another account: saved, but never shown as theirs.
  if v_old is distinct from p_handle and exists (
    select 1
      from public.consumer_instagram o
      join public.consumers oc on oc.id = o.consumer_id
     where o.instagram_handle = p_handle
       and o.instagram_proved_at is not null
       and oc.deleted_at is null
       and o.consumer_id <> p_consumer_id
  ) then
    v_show := false;
  end if;

  if v_old is distinct from p_handle then
    insert into public.consumer_instagram as ci (
      consumer_id, instagram_handle, instagram_handle_shown, instagram_verified_at
    ) values (p_consumer_id, p_handle, v_show, now())
    on conflict (consumer_id) do update set
      instagram_handle = excluded.instagram_handle,
      instagram_handle_shown = excluded.instagram_handle_shown,
      instagram_verified_at = excluded.instagram_verified_at,
      instagram_followers_count = null,
      instagram_synced_at = null;
  else
    update public.consumer_instagram set instagram_handle_shown = v_show where consumer_id = p_consumer_id;
  end if;
  return v_show;
end;
$function$;

-- ━━━ 2 ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
-- The trigger refuses a handle proved elsewhere; those rows are left off.
update public.consumer_instagram i
   set instagram_handle_shown = true
 where i.instagram_handle is not null
   and i.instagram_handle_shown is distinct from true
   and (i.instagram_proved_at is not null
        or not exists (
          select 1
            from public.consumer_instagram o
            join public.consumers oc on oc.id = o.consumer_id
           where o.instagram_handle = i.instagram_handle
             and o.instagram_proved_at is not null
             and oc.deleted_at is null
             and o.consumer_id <> i.consumer_id
        ));
