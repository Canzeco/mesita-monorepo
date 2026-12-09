// One door for every Add a place on the guest web (MESITA-6500): the button
// dispatches, the one AddPlaceDialog in the shell listens.
export const ADD_PLACE_EVENT = "mesita:add-place";

export function openAddPlace(term = ""): void {
  window.dispatchEvent(new CustomEvent(ADD_PLACE_EVENT, { detail: { term } }));
}
