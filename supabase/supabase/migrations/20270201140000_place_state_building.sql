-- MESITA-6926: Create runs the whole pipeline. A new place is `building`
-- until its first build ends; guests see only `active` places (RLS
-- places_select_public_visible, readPlaces guestVisible), so a building place
-- is hidden everywhere without a second filter. Its own file: a new enum value
-- cannot be used in the transaction that adds it.
alter type public.place_state add value if not exists 'building';
