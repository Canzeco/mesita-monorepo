import { useLocalSearchParams, useRouter } from "expo-router";

import { AddPreviewScreen } from "@/features/place/screens/add-preview-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** One Google place about to be added: what it is, and what to buy. */
export default function Route() {
  const router = useRouter();
  const { gid = "", name = "", address } = useLocalSearchParams<{ gid?: string; name?: string; address?: string }>();
  return (
    <AddPreviewScreen
      key={gid}
      target={{ gid, name, address: address ?? null }}
      onOpen={(id) => router.replace({ pathname: "/place/[id]", params: { id } })}
      onPay={({ plan, priceCents }) =>
        router.push({
          pathname: "/place/add-pay",
          params: { gid, name, ...(address ? { address } : {}), ...(plan !== null ? { plan: String(plan) } : {}), ...(priceCents ? { cents: String(priceCents) } : {}) },
        })
      }
    />
  );
}
