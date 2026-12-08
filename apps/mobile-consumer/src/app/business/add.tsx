import { ComingScreen } from "@/features/business/screens/coming-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  return <ComingScreen title="Add a place" line="places.addSub" webPath="/add" />;
}
