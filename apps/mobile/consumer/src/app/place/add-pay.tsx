import { useLocalSearchParams, useRouter } from "expo-router";

import { AddPayScreen } from "@/features/place/screens/add-pay-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The last step before Stripe: the referral code and the total. */
export default function Route() {
  const router = useRouter();
  const { gid = "", name = "", address, plan, cents } = useLocalSearchParams<{ gid?: string; name?: string; address?: string; plan?: string; cents?: string }>();
  const priceCents = Number(cents);
  return (
    <AddPayScreen
      target={{ gid, name, address: address ?? null }}
      plan={plan === "0" ? 0 : plan === "1" ? 1 : null}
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
