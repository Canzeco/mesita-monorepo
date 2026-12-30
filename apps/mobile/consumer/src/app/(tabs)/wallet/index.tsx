import { useRouter, type Href } from "expo-router";
import { Platform } from "react-native";

import { signOut, useCapabilities } from "@/features/auth";
import { useOpenBillPlace } from "@/features/pay";
import { MyWalletScreen } from "@/features/wallet/screens/my-wallet-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** THE WALLET (MESITA-8174): the page Mesita Wallet opens on, the same file. */
export default function Route() {
  const router = useRouter();
  const { payments } = useCapabilities();
  const billPlaceId = useOpenBillPlace(payments);
  return (
    <MyWalletScreen
      billPlaceId={billPlaceId}
      onMethod={() => router.push("/pay/methods")}
      onBuy={() => router.push({ pathname: "/pay/places", params: { door: "prepay" } })}
      // A browser has no camera page for it: the phone alone scans (MESITA-8153).
      onAdd={Platform.OS === "web" ? undefined : () => router.push("/scan")}
      onOtherSignIn={() => void signOut()}
      go={(path) => router.push(path as Href)}
    />
  );
}
