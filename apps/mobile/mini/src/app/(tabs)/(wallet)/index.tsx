import { useRouter, type Href } from "expo-router";

import { signOut, useCapabilities } from "@/features/auth";
import { useOpenBillPlace } from "@/features/pay";
import { MyWalletScreen } from "@/features/wallet/screens/my-wallet-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const billPlaceId = useOpenBillPlace(useCapabilities().payments);
  return (
    <MyWalletScreen
      billPlaceId={billPlaceId}
      onAdd={() => router.push("/scan")}
      onOtherSignIn={() => void signOut()}
      go={(path) => router.push(path as Href)}
    />
  );
}
