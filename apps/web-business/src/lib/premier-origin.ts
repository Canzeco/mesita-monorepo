// Where a place's Upgrade came from (Refill until MESITA-3175, Boost until MESITA-3199), in the words Premier
// uses (MESITA-3166, Design D9). Never a guest's name.

// `owner` (MESITA-5893): the place's owner bought it, from this console.
export type RefillOrigin = "mesita" | "guest" | "owner";

export const REFILL_ORIGIN: Record<RefillOrigin, string> = {
  mesita: "Given by Mesita",
  guest: "Bought by a guest",
  owner: "Bought by the owner",
};

/** place_manual_premier.source → its origin. */
export const ORIGIN_OF_SOURCE: Record<string, RefillOrigin> = { admin: "mesita", purchase: "guest" };
