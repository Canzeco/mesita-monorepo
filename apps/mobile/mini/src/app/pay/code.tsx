import { useLocalSearchParams, useRouter } from "expo-router";

import { CodeScreen } from "@/features/pay/screens/code-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const { placeId, billId } = useLocalSearchParams<{ placeId?: string; billId?: string }>();
  return <CodeScreen placeId={placeId ?? ""} initialBillId={billId ?? null} onClose={() => (router.canGoBack() ? router.back() : router.replace("/pay"))} />;
}
