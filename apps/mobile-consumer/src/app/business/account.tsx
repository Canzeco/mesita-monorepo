import { ComingScreen } from "@/features/business/screens/coming-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  return <ComingScreen title="Account" line={null} webPath="/account" />;
}
