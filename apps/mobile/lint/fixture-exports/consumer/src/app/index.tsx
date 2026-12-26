import "@/lib/lost";
import "@/lib/torn";
import main, { renamed } from "@/lib/aliased";
import { member, read, starred } from "@/lib";
import type { Kind } from "@/lib/names";
import { pulled } from "@/lib/names";
import * as space from "@/lib/space";
import * as whole from "@/lib/whole";
import Mark from "../../../shared/assets/mark.svg";
import words from "../../../shared/assets/words.json";

export { RouteError as ErrorBoundary } from "@/features/pay/route-error";

const lazy = async () => (await import("@/lib/lazy")).wanted;
const home = () => require("@/lib/actual").home;

export default function Index(kind: Kind, shape: import("@/lib/shape").Shape) {
  return [main, renamed, read, member, starred, pulled, space.member, whole.one, whole, Mark, words, lazy, home, kind, shape];
}
