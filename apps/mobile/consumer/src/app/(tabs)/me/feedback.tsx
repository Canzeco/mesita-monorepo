import { useRouter } from "expo-router";

import { FeedbackScreen } from "@/features/settings/screens/feedback-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return <FeedbackScreen onDone={() => router.back()} />;
}
