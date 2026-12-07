import { MethodsLoadingScreen } from "@/components/consumer/wallet/methods-skeleton";

// /me/methods' frame (MESITA-4526): the page's own frame and panel in bones,
// the same box the page draws while it reads (MESITA-6269).
export default function Loading() {
  return <MethodsLoadingScreen />;
}
