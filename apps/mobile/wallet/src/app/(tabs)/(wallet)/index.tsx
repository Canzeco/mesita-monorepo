import { useRouter, type Href } from "expo-router";

import { signOut } from "@/features/auth";
import { useOpenBillPlace } from "@/features/pay";
import { MyWalletScreen } from "@/features/wallet/screens/my-wallet-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const billPlaceId = useOpenBillPlace();
  return (
    <MyWalletScreen
      billPlaceId={billPlaceId}
      onMethod={() => router.push("/pay/methods")}
      onBuy={() => router.navigate("/buy")}
      onPay={() => router.navigate("/pay")}
      onAdd={() => router.push("/scan")}
      onOtherSignIn={() => void signOut()}
      go={(path) => router.push(path as Href)}
    />
  );
}
