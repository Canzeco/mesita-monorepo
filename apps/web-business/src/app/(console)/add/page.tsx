import { redirect } from "next/navigation";
import { PLACES } from "@/lib/routes";

// Add a place (MESITA-6273) is part of Switch place since MESITA-6720 (Pato:
// "add a place and select … must be the same page"): its search sits on
// /places, over your places. Old links land there.
export default function AddPlacePage() {
  redirect(`${PLACES}#find`);
}
