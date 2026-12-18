import { word } from "@/i18n/word";
// Where a place's Upgrade came from (Refill until MESITA-3175, Boost until MESITA-3199), in the words Premier
// uses (MESITA-3166, Design D9). Never a guest's name.

// `owner` (MESITA-5893): the place's owner bought it, from this console.
export type RefillOrigin = "mesita" | "guest" | "owner";

export const REFILL_ORIGIN: Record<RefillOrigin, string> = {
  get mesita() { return word("premier.label.givenByMesita"); },
  get guest() { return word("premier.label.boughtByAGuest"); },
  get owner() { return word("premier.label.boughtByTheOwner"); },
};
