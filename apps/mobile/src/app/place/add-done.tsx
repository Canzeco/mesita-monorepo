import { useLocalSearchParams, useRouter } from "expo-router";

import { useGate } from "@/features/auth";
import { AddDoneScreen } from "@/features/place/screens/add-done-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Back from paying to add a place: ?place_create=<row>, &cancel=1 when the
 *  guest backed out (MESITA-6289, the web's /search/add/done). `visitor=1`:
 *  paid with no account (MESITA-6761); a bare link is read as who is here. */
export default function Route() {
  const router = useRouter();
  const { place_create, cancel, gid, visitor } = useLocalSearchParams<{ place_create?: string; cancel?: string; gid?: string; visitor?: string }>();
  const member = useGate().member;
  return (
    <AddDoneScreen
      key={typeof place_create === "string" ? place_create : ""}
      rowId={typeof place_create === "string" ? place_create.trim() : ""}
      cancelled={cancel === "1"}
      visitor={visitor === "1" || !member}
      gid={typeof gid === "string" ? gid : null}
      onOpen={(id) => router.replace({ pathname: "/place/[id]", params: { id } })}
      onSearch={() => router.replace("/search")}
    />
  );
}
