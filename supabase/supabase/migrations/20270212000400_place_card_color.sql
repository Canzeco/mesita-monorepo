-- MESITA-8097 (Pato, 2026-12-28): each place's card has one of eight light
-- colours. The build picks it from the place's photo until someone owns the
-- place; from then on it is the owner's.
--
--   1. place_settings.card_color holds a key of the list, never a hex. The
--      list is CARD_COLORS (packages/place-profile/src/lib/card-colors.ts).
--      Null is drawn pink.
--   2. place_card_color_pick is the build's only door: it writes nothing on a
--      claimed place. The owner's pick is business-payment-set's.
--   3. The places that exist get a colour by their id, so a guest's stack is
--      not one colour from the first day.
--
-- Rollback: a follow-up migration that drops the function and the column,
-- once no deployed function names them.

alter table public.place_settings
  add column if not exists card_color text
  constraint place_settings_card_color_check
  check (card_color in ('pink', 'peach', 'yellow', 'green', 'teal', 'blue', 'lilac', 'grey'));
comment on column public.place_settings.card_color is
  'MESITA-8097: the colour of the place''s card, a key of CARD_COLORS. The build''s until the place is claimed, then its owner''s. Null is drawn pink.';

create or replace function public.place_card_color_pick(p_place_id uuid, p_color text)
returns boolean
language plpgsql
security definer
set search_path to 'pg_catalog', 'public', 'pg_temp'
as $function$
begin
  update public.place_settings
     set card_color = p_color
   where place_id = p_place_id
     and internal.place_owner(p_place_id) is null;
  return found;
end;
$function$;
comment on function public.place_card_color_pick(uuid, text) is
  'MESITA-8097: the build''s pick of a card''s colour. False, and nothing written, when someone owns the place.';
revoke all on function public.place_card_color_pick(uuid, text) from public, anon, authenticated;
grant execute on function public.place_card_color_pick(uuid, text) to service_role;

update public.place_settings
   set card_color = (array['pink', 'peach', 'yellow', 'green', 'teal', 'blue', 'lilac', 'grey'])[1 + (hashtext(place_id::text)::bigint & 7)]
 where card_color is null;
