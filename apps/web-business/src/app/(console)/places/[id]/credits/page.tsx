import { redirect } from "next/navigation";

// Credit is a card on Payments since MESITA-6275 (Pato, 2026-12-06: "Merge
// Offers and Credit into one page called Payments"). An old link or bookmark
// lands on that card.
export default async function CreditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/places/${encodeURIComponent(id)}/payments#credits-account`);
}
