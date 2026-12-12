import { redirect } from "next/navigation";
import { PLACES } from "@/lib/routes";

// Add a place (MESITA-6273) is part of Switch place since MESITA-6720 (Pato:
// "add a place and select … must be the same page"): its search sits on
// /places, over your places. Old links land there. A Checkout opened before
// MESITA-6788 still returns here, so its row and cancel mark go along: without
// them the paid place's claim never opens.
export default async function AddPlacePage({
  searchParams,
}: {
  searchParams: Promise<{ place_create?: string | string[]; cancel?: string | string[] }>;
}) {
  const { place_create: row, cancel } = await searchParams;
  const query = new URLSearchParams();
  if (typeof row === "string") query.set("place_create", row);
  if (cancel === "1") query.set("cancel", "1");
  redirect(`${PLACES}${query.size > 0 ? `?${query}` : ""}#find`);
}
