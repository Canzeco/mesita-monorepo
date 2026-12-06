import { redirect } from "next/navigation";
import { PayReceiptScreen } from "@/components/consumer/pay/PayReceiptScreen";
import { isRouteId } from "@/lib/routes/map";
import { href } from "@/lib/routes/href";

export const dynamic = "force-dynamic";

// /wallet/receipt/<paymentId> — a paid bill's proof (MESITA-3459, MESITA-3614).
export default async function Page({ params }: { params: Promise<{ paymentId: string }> }) {
  const { paymentId } = await params;
  if (!isRouteId(paymentId)) redirect(href("pay"));
  return <PayReceiptScreen paymentId={paymentId} />;
}
