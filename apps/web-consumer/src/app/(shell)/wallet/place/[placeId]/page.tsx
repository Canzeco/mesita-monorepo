import { redirect } from "next/navigation";
import { WalletPlaceScreen } from "@/components/consumer/wallet/WalletPlaceScreen";
import { isRouteId } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";

export const dynamic = "force-dynamic";

// /wallet/place/<placeId> — a place's Loyalty Card (MESITA-3533, MESITA-3614).
export default async function Page({ params }: { params: Promise<{ placeId: string }> }) {
  const { placeId } = await params;
  if (!isRouteId(placeId)) redirect(href("pay"));
  return <WalletPlaceScreen placeId={placeId} />;
}
