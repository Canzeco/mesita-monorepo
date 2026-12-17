import { useLocalSearchParams, useRouter } from "expo-router";

import { AddPayScreen } from "@/features/place/screens/add-pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The last step before Stripe: the referral code and the total. */
export default function Route() {
  const router = useRouter();
  const { gid = "", name = "", address, cents } = useLocalSearchParams<{ gid?: string; name?: string; address?: string; cents?: string }>();
  const priceCents = Number(cents);
  return (
    <AddPayScreen
      target={{ gid, name, address: address ?? null }}
      priceCents={Number.isSafeInteger(priceCents) && priceCents > 0 ? priceCents : null}
      onOpen={(id) => router.replace({ pathname: "/place/[id]", params: { id } })}
      onReturned={(rowId, cancelled) => {
        const params = { place_create: rowId, gid, ...(cancelled ? { cancel: "1" } : {}) };
        // Paid: the pay page is over. Closed: it is still one step back.
        if (cancelled) router.push({ pathname: "/place/add-done", params });
        else router.replace({ pathname: "/place/add-done", params });
      }}
    />
  );
}
