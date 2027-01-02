// expect: nothing
// A route both guest apps have: a route like any other.
import { PayScreen } from "@/features/pay/screens/pay-screen";

export default function Route() {
  return PayScreen;
}

const RouteError = () => null;
export { RouteError as ErrorBoundary };
