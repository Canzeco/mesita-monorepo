import { KitScreen } from "@/features/business/screens/kit-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Business kit drawn once for `pnpm shot /kit` (MESITA-6350). */
export default function Route() {
  return <KitScreen />;
}
