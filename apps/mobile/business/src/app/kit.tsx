import { KitScreen } from "@/features/business/screens/kit-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The Business kit's sample page, opened by link on a dev or simulator build of Mesita Business (MESITA-6350). */
export default function Route() {
  return <KitScreen />;
}
