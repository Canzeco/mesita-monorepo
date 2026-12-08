// The Business side (A2 §13). Routes import screens from ./screens; the
// guest side reads only which side to reopen on.
export { readSide, type Side } from "./access/side";
export { ACCOUNT, ADD_PLACE, PLACES, TAB_META, placeHref, type PlaceTab } from "./access/menu";
