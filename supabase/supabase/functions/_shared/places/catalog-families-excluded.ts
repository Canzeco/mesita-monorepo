// The types that sit in no family: the not-social rest (`NO_FAMILY_TYPES`)
// and the retired rails (`RETIRED_RAIL_TYPES`). The family list and its
// history are in catalog-families.ts; the dictionary that maps them is
// catalog-families-dictionary.ts.

/**
 * Not social, still (MESITA-2468, kept by MESITA-2888): the sport, fitness
 * and beauty places a guest goes to alone. Every one sits in no family;
 * `catalog-families.test.ts` pins it. Spas, saunas and baths left this list
 * for the Spa rail; golf and rinks for Fun. MESITA-2962 sent back massage,
 * yoga, pools, sports complexes, shops and the public places Tourist held.
 */
export const NO_FAMILY_TYPES = [
  "gym",
  "fitness_center",
  "sports_club",
  "sports_coaching",
  "sports_school",
  "tennis_court",
  "athletic_field",
  "padel_club",
  "tennis_club",
  "soccer_field",
  "climbing_gym",
  "crossfit_box",
  "pilates_studio",
  "dance_studio",
  "martial_arts",
  "beauty_salon",
  "hair_salon",
  "hair_care",
  "nail_salon",
  "barber_shop",
  "barbershop",
  "beautician",
  "makeup_artist",
  "skin_care_clinic",
  "tanning_studio",
  "foot_care",
  "body_art_service",
  "medical_spa",
  "tattoo_studio",
  "ski_resort",
  "childrens_camp",
  "cycling_park",
  "off_roading_area",
  "dog_park",
  "art_studio",
  // Off Mesita (MESITA-2962, Pato 2026-10-28: "a beaty salon must not be
  // allowed in mesita", then the audit's reds): a service used alone, a
  // fitness place, a shop, or a public place nobody runs.
  "massage",
  "yoga_studio",
  "swimming_pool",
  "sports_complex",
  "sports_activity_location",
  "skateboard_park",
  "candy_store",
  "tea_store",
  "health_food_store",
  "shopping_mall",
  "internet_cafe",
  "park",
  "city_park",
  "state_park",
  "national_park",
  "garden",
  "plaza",
  "fountain",
  "sculpture",
  "monument",
  "historical_landmark",
  "historical_place",
  "cultural_landmark",
  "scenic_spot",
  "hiking_area",
  "mountain_peak",
  "lake",
  "beach",
  "marina",
  "picnic_ground",
  "playground",
] as const;

/**
 * Off Mesita (MESITA-4571; Fun's types and casinos are back, MESITA-4588)
 * (Pato 2026-11-21: "think what makes sense for
 * mesita … reduce the size or list of allowed google categories"). A Mesita
 * place is one where a guest sits at a table, orders and pays a bill — what
 * Reservations and Prepayments need. These Google types are not: the rails
 * that left (Family, Fun, Cinema, Casino, Spa, Tourism) and, below them, the
 * halls, stadiums, shops and stands. Each sits in no family, so Search hides
 * it and Create refuses it (`catalog_membership.enabled` is off for every
 * one, flipped in the same migration). `catalog-families.test.ts` pins it.
 */
export const RETIRED_RAIL_TYPES = [
  "movie_theater",
  "performing_arts_theater",
  "theater",
  "spa",
  "massage_spa",
  "sauna",
  "wellness_center",
  "public_bath",
  "temazcal",
  "hot_springs",
  "zoo",
  "aquarium",
  "wildlife_park",
  "indoor_playground",
  "ferris_wheel",
  "planetarium",
  "tourist_attraction",
  "cultural_center",
  "museum",
  "art_museum",
  "history_museum",
  "art_gallery",
  "botanical_garden",
  "observation_deck",
  "market",
  "flea_market",
  "farmers_market",
  // Not a table (MESITA-4571): halls and stadiums sell seats, shops and
  // stands sell goods to go, a food court is a building.
  "concert_hall",
  "concert_venue",
  "amphitheatre",
  "philharmonic_hall",
  "opera_house",
  "auditorium",
  "stadium",
  "arena",
  "vineyard",
  "chocolate_factory",
  "chocolate_shop",
  "confectionery",
  "coffee_roastery",
  "coffee_stand",
  "hot_dog_stand",
  "pizza_delivery",
  "meal_takeaway",
  "food_court",
] as const;
