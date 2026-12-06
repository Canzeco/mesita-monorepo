import { CardMethodPage } from "@/components/consumer/wallet/CardMethodPage";
import { safeDecode } from "@/lib/safe-decode";

export default async function Page({ params }: { params: Promise<{ cardId: string }> }) {
  const { cardId } = await params;
  return <CardMethodPage cardId={safeDecode(cardId)} />;
}
