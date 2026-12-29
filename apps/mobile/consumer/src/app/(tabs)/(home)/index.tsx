import { useLocalSearchParams, useRouter, type Href } from "expo-router";
import { useEffect } from "react";

import { DISCOVERY_IN_BAR, signOut, useCapabilities } from "@/features/auth";
import { useOpenBillPlace } from "@/features/pay";
import { MyWalletScreen } from "@/features/wallet/screens/my-wallet-screen";

import HomeRoute from "../me/discovery/index";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** THE FIRST TAB, at `/`: the Wallet, or Home while Discovery is in the bar
 *  (features.discoveryInBar, MESITA-8122). */
export default DISCOVERY_IN_BAR ? HomeRoute : WalletRoute;

function WalletRoute() {
  const router = useRouter();
  const { payments } = useCapabilities();
  const billPlaceId = useOpenBillPlace(payments);
  // A link to one of Home's lenses (`/?lens=social`, features/auth/links.ts)
  // opens Home where it lives now, once, over Me.
  const { lens } = useLocalSearchParams<{ lens?: string }>();
  useEffect(() => {
    if (!lens) return;
    router.setParams({ lens: undefined });
    router.navigate({ pathname: "/me/discovery", params: { lens } });
  }, [lens, router]);
  return (
    <MyWalletScreen
      billPlaceId={billPlaceId}
      // With Payments off there is no Payment methods page (app/pay/_layout.tsx).
      onMethod={payments ? () => router.push("/pay/methods") : undefined}
      onAdd={() => router.push("/scan")}
      onOtherSignIn={() => void signOut()}
      go={(path) => router.push(path as Href)}
    />
  );
}
