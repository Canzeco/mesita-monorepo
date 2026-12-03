import { getPlacePayments } from "@/lib/business-api";
import { Card } from "@/components/shell/Page";
import { CreditsPanel } from "./CreditsPanel";

export const dynamic = "force-dynamic";
export const metadata = { title: "Credit" };

// The Credit page (MESITA-5460, Pato 2026-12-02: "separate offers and credit"):
// the Credits Agreement and the credit lines, out of Offers. The old ledger
// page of this name went in MESITA-4555; its address was a redirect since.
// Same read as Offers (business-web-get-payments): the limit, the lines and
// the request catalog move with the offers.
export default async function CreditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const payments = await getPlacePayments(id);
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 pb-8">
      {payments.ok ? (
        <CreditsPanel placeId={id} initial={payments.data} />
      ) : (
        <Card>
          <p className="font-semibold">Credit didn&apos;t load.</p>
          <p className="text-muted-foreground mt-1 text-sm">{payments.error}</p>
        </Card>
      )}
    </div>
  );
}
