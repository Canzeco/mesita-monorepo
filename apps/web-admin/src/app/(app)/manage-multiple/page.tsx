import { MultiplePlacesClient } from "./MultiplePlacesClient";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Objects › Multiple Places: Google Search, Mesita Search, Actions
// (MESITA-7378). `?find=` is no longer read: Google Search is always open.
export default function ManageMultiplePlacesPage() {
  return <MultiplePlacesClient />;
}
