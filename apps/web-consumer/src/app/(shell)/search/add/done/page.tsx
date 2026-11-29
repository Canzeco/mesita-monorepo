import { PlaceCreateReturn } from "@/components/consumer/search/PlaceCreateReturn";

export const dynamic = "force-dynamic";

// Back from Stripe Checkout after paying to add a place (MESITA-5180):
// ?place_create=<row_id>, &cancel=1 when the guest backed out. The client
// asks the server what the payment came to; nothing is decided here.
export default async function PlaceCreateDonePage({
  searchParams,
}: {
  searchParams: Promise<{ place_create?: string; cancel?: string }>;
}) {
  const { place_create, cancel } = await searchParams;
  const rowId = typeof place_create === "string" ? place_create.trim() : "";
  return <PlaceCreateReturn key={rowId} rowId={rowId} cancelled={cancel === "1"} />;
}
