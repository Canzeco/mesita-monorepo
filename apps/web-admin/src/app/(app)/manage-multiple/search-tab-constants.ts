export const MAX_QUERIES = 200;
export const MAX_RESULTS = 50;

/** The most catalogue batches one All places run asks for (2,000 places
 *  each). Multiple Places' browser loop and listAllPlaces both stop here; a
 *  run that does reads "N of total (capped)", never complete. */
export const MAX_CATALOG_BATCHES = 50;

// How many Google hits to fetch per query — operational, not a quality
// policy. Rating / review floors and types live on Discovery › Map
// for text hits AND named Place IDs.
export const RESULTS_OPTIONS: { label: string; value: number }[] = [
  { label: "1", value: 1 },
  { label: "10", value: 10 },
  { label: "20", value: 20 },
  { label: "50", value: 50 },
];
