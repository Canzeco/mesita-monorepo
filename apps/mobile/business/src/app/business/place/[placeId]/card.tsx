import { CardScreen } from "@/features/business/screens/card-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// The place's own Mesita card (the web's /card, MESITA-7758).
export default function Route() {
  return <CardScreen />;
}
