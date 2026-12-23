-- MESITA-7704 — the pictures of a Rewards card: where they are kept, and who
-- may draw one.
--
-- 1. The public bucket `reward-cards`. A picture is read by its public address
--    (the card page, Apple Wallet, Google Wallet), which needs no policy; there
--    is none, so no client can list the bucket or write to it.
-- 2. reward_card_pictures: one row per picture asked for, by the name it has in
--    the bucket. `stored_path` is the object that answers for it: itself, or
--    the brand card when the place's photo is too small to draw.
-- 3. reward_card_picture_claim lets ONE caller draw a picture at a time: three
--    tries two minutes apart, then one a day, so a photo that cannot be read
--    is not fetched on every guest's visit to the page.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reward-cards', 'reward-cards', true, 5242880, array['image/png', 'application/wasm'])
on conflict (id) do nothing;

create table public.reward_card_pictures (
  path text primary key check (char_length(path) between 1 and 200),
  attempts integer not null default 0 check (attempts >= 0),
  claimed_at timestamptz,
  stored_path text,
  stored_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  constraint reward_card_pictures_stored check ((stored_path is null) = (stored_at is null))
);
comment on table public.reward_card_pictures is
  'MESITA-7704: the Rewards card pictures asked for, by their name in the bucket reward-cards. stored_path is the object to show once drawn; attempts and claimed_at let one caller draw at a time. Written only by reward_card_picture_claim and reward_card_picture_done. Service role only.';

alter table public.reward_card_pictures enable row level security;
revoke all on table public.reward_card_pictures from public, anon, authenticated;
grant all on table public.reward_card_pictures to service_role;

create function public.reward_card_picture_claim(p_path text)
 returns boolean
 language plpgsql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
declare
  v_taken boolean;
begin
  insert into public.reward_card_pictures as t (path, attempts, claimed_at)
  values (p_path, 1, now())
  on conflict (path) do update
     set attempts = t.attempts + 1, claimed_at = now()
   where t.stored_path is null
     and (t.claimed_at is null
          or t.claimed_at < now() - case when t.attempts < 3 then interval '2 minutes' else interval '1 day' end)
  returning true into v_taken;
  return coalesce(v_taken, false);
end;
$function$;
revoke all on function public.reward_card_picture_claim(text) from public, anon, authenticated;
grant execute on function public.reward_card_picture_claim(text) to service_role;
comment on function public.reward_card_picture_claim(text) is
  'MESITA-7704: takes one try at drawing a Rewards card picture. Of two callers at once one gets true. False once it is stored, while a claim younger than two minutes holds it, and after three tries until a day has passed. Service role only.';

create function public.reward_card_picture_done(p_path text, p_stored_path text, p_error text)
 returns void
 language sql
 security definer
 set search_path to pg_catalog, public, pg_temp
as $function$
  update public.reward_card_pictures
     set stored_path = coalesce(p_stored_path, stored_path),
         stored_at = case when p_stored_path is null then stored_at else now() end,
         last_error = case when p_stored_path is null then left(p_error, 300) end
   where path = p_path;
$function$;
revoke all on function public.reward_card_picture_done(text, text, text) from public, anon, authenticated;
grant execute on function public.reward_card_picture_done(text, text, text) to service_role;
comment on function public.reward_card_picture_done(text, text, text) is
  'MESITA-7704: writes down how a draw went: the object to show, or why there is none. A late failure never unsets a picture that is stored. Service role only.';
