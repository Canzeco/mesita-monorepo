-- MESITA-7704 — reward-cards: the public bucket of Rewards card pictures.
--
-- A card picture is the place's photo under a dark fade with N of M circles,
-- drawn by Mesita (_shared/rewards/card-picture.ts) and stored once per place,
-- photo, layout and state:
--
--   <place id>/<version>/<layout>-<filled>-of-<total>.png
--
-- Public: the card page, Apple Wallet and Google Wallet read a picture
-- straight from its public URL. Only the service role writes (the Edge
-- Functions); no client role holds a write policy, so none can.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reward-cards', 'reward-cards', true, 5242880, array['image/png'])
on conflict (id) do nothing;

drop policy if exists "reward_cards_public_read" on storage.objects;
create policy "reward_cards_public_read"
  on storage.objects
  for select
  to public
  using (bucket_id = 'reward-cards');
