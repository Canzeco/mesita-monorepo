// expect: import/no-restricted-paths
import { bill } from "@/features/pay/model";

export const x = bill;

const RouteError = () => null;
export { RouteError as ErrorBoundary };
