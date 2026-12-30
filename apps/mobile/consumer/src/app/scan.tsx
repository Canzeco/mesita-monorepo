import { useRouter } from "expo-router";

import { ScanScreen } from "@/features/wallet/screens/scan-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <ScanScreen
      onClose={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onAdded={(id) => router.replace({ pathname: "/wallet/place/[id]", params: { id } })}
      onProfile={() => router.push("/me/profile")}
    />
  );
}
