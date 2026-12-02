import { redirect } from "next/navigation";
import { SendCreditPage } from "@/components/consumer/wallet/SendCredit";
import { isRouteId } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";

export const dynamic = "force-dynamic";

// /wallet/place/<placeId>/send — send credit held at one place to a friend,
// its own page (MESITA-4096); it was a sheet over the Loyalty Card.
export default async function Page({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  if (!isRouteId(placeId)) redirect(href("walletSend"));
  return <SendCreditPage placeId={placeId} />;
}
