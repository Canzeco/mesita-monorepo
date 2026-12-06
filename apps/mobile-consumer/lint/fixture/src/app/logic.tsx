// expect: no-restricted-imports
import { Button } from "@/components/button";

export const x = Button;

const RouteError = () => null;
export { RouteError as ErrorBoundary };
