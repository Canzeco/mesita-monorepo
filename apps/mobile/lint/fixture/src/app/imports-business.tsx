// expect: import/no-restricted-paths
// Mesita's routes never import Business, not even a screen: its pages are
// Mesita Business's (src/app-business).
import { HomeScreen } from "@/features/business/screens/home-screen";

export const x = [HomeScreen];

const RouteError = () => null;
export { RouteError as ErrorBoundary };
