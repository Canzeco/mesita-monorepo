// expect: nothing
import { bill } from "@/features/pay";
import { PayScreen } from "@/features/pay/screens/pay-screen";

export const x = [bill, PayScreen];

const RouteError = () => null;
export { RouteError as ErrorBoundary };
