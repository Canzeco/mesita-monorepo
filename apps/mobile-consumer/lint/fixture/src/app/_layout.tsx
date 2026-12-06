// expect: nothing
import { Button } from "@/components/button";
import { edge } from "@/lib/edge";

export const x = [Button, edge];

const RouteError = () => null;
export { RouteError as ErrorBoundary };
