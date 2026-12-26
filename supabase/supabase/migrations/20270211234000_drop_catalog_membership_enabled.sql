-- MESITA-7996, 2 of 2: drop catalog_membership.enabled. The CHECK
-- catalog_membership_allowed_only makes it true on every row, so the row itself
-- is the permission. 1 of 2 (PR 7693) stopped every reader.
--
-- Production, read-only, 2026-12-26: 175 rows, 0 not true. No SQL function,
-- view, policy, trigger, cron command, index or grant names the column; only
-- its default and that CHECK depend on it. The last functions that selected it
-- (consumer-web-create-place, consumer-web-get-place-create) were deleted under
-- MESITA-5883 before this merged.
--
-- Data: `enabled` was true for each of these 175 slugs and no other row:
--   acai_shop adventure_sports_center afghani_restaurant african_restaurant
--   american_restaurant amusement_center amusement_park argentinian_restaurant
--   asian_fusion_restaurant asian_restaurant australian_restaurant
--   austrian_restaurant bagel_shop bakery bangladeshi_restaurant bar
--   bar_and_grill barbecue_restaurant basque_restaurant bavarian_restaurant
--   beer_garden belgian_restaurant bistro bowling_alley brazilian_restaurant
--   breakfast_restaurant brewery brewpub british_restaurant brunch_restaurant
--   buffet_restaurant burmese_restaurant burrito_restaurant cafe cafeteria
--   cajun_restaurant cake_shop californian_restaurant cambodian_restaurant
--   cantonese_restaurant caribbean_restaurant casino cat_cafe
--   chicken_restaurant chicken_wings_restaurant chilean_restaurant
--   chinese_noodle_restaurant chinese_restaurant cocktail_bar coffee_shop
--   colombian_restaurant comedy_club croatian_restaurant cuban_restaurant
--   czech_restaurant dance_hall danish_restaurant deli dessert_restaurant
--   dessert_shop dim_sum_restaurant diner dog_cafe donut_shop
--   dumpling_restaurant dutch_restaurant eastern_european_restaurant
--   ethiopian_restaurant european_restaurant falafel_restaurant
--   family_restaurant fast_food_restaurant filipino_restaurant
--   fine_dining_restaurant fish_and_chips_restaurant fondue_restaurant
--   french_restaurant fusion_restaurant gastropub german_restaurant
--   go_karting_venue golf_course greek_restaurant gyro_restaurant
--   halal_restaurant hamburger_restaurant hawaiian_restaurant hookah_bar
--   hot_dog_restaurant hot_pot_restaurant hungarian_restaurant ice_cream_shop
--   ice_skating_rink indian_restaurant indonesian_restaurant
--   indoor_golf_course irish_pub irish_restaurant israeli_restaurant
--   italian_restaurant japanese_curry_restaurant japanese_izakaya_restaurant
--   japanese_restaurant juice_shop karaoke kebab_shop
--   korean_barbecue_restaurant korean_restaurant latin_american_restaurant
--   lebanese_restaurant live_music_venue lounge_bar malaysian_restaurant
--   mediterranean_restaurant mexican_restaurant middle_eastern_restaurant
--   miniature_golf_course mongolian_barbecue_restaurant moroccan_restaurant
--   night_club noodle_shop north_indian_restaurant oyster_bar_restaurant
--   paintball_center pakistani_restaurant pastry_shop persian_restaurant
--   peruvian_restaurant pizza_restaurant polish_restaurant
--   portuguese_restaurant pub race_course ramen_restaurant restaurant
--   roller_coaster romanian_restaurant russian_restaurant salad_shop
--   sandwich_shop scandinavian_restaurant seafood_restaurant
--   shawarma_restaurant snack_bar soul_food_restaurant soup_restaurant
--   south_american_restaurant south_indian_restaurant
--   southwestern_us_restaurant spanish_restaurant sports_bar
--   sri_lankan_restaurant steak_house sushi_restaurant swiss_restaurant
--   taco_restaurant taiwanese_restaurant tapas_restaurant tea_house
--   tex_mex_restaurant thai_restaurant tibetan_restaurant tonkatsu_restaurant
--   turkish_restaurant ukrainian_restaurant vegan_restaurant
--   vegetarian_restaurant video_arcade vietnamese_restaurant water_park
--   western_restaurant wine_bar winery yakiniku_restaurant yakitori_restaurant
--
-- Lock: ACCESS EXCLUSIVE on this 175-row table only; lock_timeout is 3s.
--
-- Rollback: a follow-up migration:
--   alter table public.catalog_membership add column if not exists enabled boolean not null default true;
--   alter table public.catalog_membership alter column enabled set default false;
--   alter table public.catalog_membership add constraint catalog_membership_allowed_only check (enabled);
--   comment on table public.catalog_membership is
--     'Google''s canonical category list (Table A). One row per type; `enabled` says whether Mesita serves it (MESITA-2891). The family dictionary it carried is gone.';
--   comment on column public.catalog_membership.enabled is
--     'MESITA-2891: this Google category is enabled on Mesita. Atlas lists the enabled and the not-enabled ones; a place whose main Google category is not enabled gets no families.';

set lock_timeout = '3s';

-- contract-drop-ok: #7693
alter table public.catalog_membership drop column if exists enabled;

comment on table public.catalog_membership is
  'The allow-list: one row per Google category Mesita allows. A category with no row is not allowed (MESITA-4576, MESITA-7996).';

reset lock_timeout;
