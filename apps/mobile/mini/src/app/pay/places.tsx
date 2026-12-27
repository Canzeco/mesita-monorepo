import { useLocalSearchParams, useRouter } from "expo-router";

import { OwnPlacesScreen } from "@/features/pay/screens/own-places-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Pay Bill's and Buy Credits' list, the guest's own places, by `?door=pay|prepay`. */
export default function Route() {
  const router = useRouter();
  const { door } = useLocalSearchParams<{ door?: string }>();
  const buying = door === "prepay";
  return (
    <OwnPlacesScreen
      door={buying ? "prepay" : "pay"}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/pay"))}
      onPick={(id) =>
        buying
          ? router.push({ pathname: "/place/[id]/offers", params: { id } })
          : // The bill takes the list's place: Back from it returns to Pay.
            router.replace({ pathname: "/pay/code", params: { placeId: id } })
      }
      onAdd={() => router.push("/scan")}
    />
  );
}
