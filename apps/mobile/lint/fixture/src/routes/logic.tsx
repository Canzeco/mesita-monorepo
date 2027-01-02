// expect: no-restricted-imports
// A shared route renders one screen: components belong in that screen.
import { Button } from "@/components/button";

export const x = Button;

const RouteError = () => null;
export { RouteError as ErrorBoundary };
