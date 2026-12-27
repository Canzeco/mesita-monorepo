import { useLocalSearchParams, useRouter } from "expo-router";

import { CodeScreen } from "@/features/pay/screens/code-screen";
import { OwnPlaceOnly } from "@/features/wallet";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { placeId, billId } = useLocalSearchParams<{ placeId?: string; billId?: string }>();
  // Pay Bill only at one of the guest's own places (MESITA-8079). A bill that
  // is already open is theirs wherever it is, and a code with no place asks
  // for none.
  return (
    <OwnPlaceOnly placeId={billId ? "" : (placeId ?? "")}>
      <CodeScreen placeId={placeId ?? ""} initialBillId={billId ?? null} onClose={() => (router.canGoBack() ? router.back() : router.replace("/pay"))} />
    </OwnPlaceOnly>
  );
}
