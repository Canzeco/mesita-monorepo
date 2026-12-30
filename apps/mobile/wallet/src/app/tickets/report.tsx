import { useLocalSearchParams, useRouter } from "expo-router";

import { FeedbackScreen } from "@/features/settings/screens/feedback-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The place did not take the guest's credits, about one visit or voucher. */
export default function Route() {
  const router = useRouter();
  const { type, id } = useLocalSearchParams<{ type?: string; id?: string }>();
  const ticket = id && (type === "visit" || type === "voucher") ? ({ type, id } as const) : null;
  return <FeedbackScreen ticket={ticket} onDone={() => router.back()} />;
}
