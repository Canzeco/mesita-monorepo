import { BillScreen } from "./BillScreen";

// /bill/<id> — the waiter's bill after it is sent (BillScreen.tsx). Keyed by
// the id, so Send again's new bill starts a fresh screen.
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <BillScreen key={id} billId={id} />;
}
