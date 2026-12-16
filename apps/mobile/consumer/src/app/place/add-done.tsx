import { useLocalSearchParams, useRouter } from "expo-router";

import { AddDoneScreen } from "@/features/place/screens/add-done-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** Back from paying to add a place: ?place_create=<row>, &cancel=1 when the
 *  guest backed out (MESITA-6289, the web's /search/add/done). */
export default function Route() {
  const router = useRouter();
  const { place_create, cancel, gid } = useLocalSearchParams<{ place_create?: string; cancel?: string; gid?: string }>();
  return (
    <AddDoneScreen
      key={typeof place_create === "string" ? place_create : ""}
      rowId={typeof place_create === "string" ? place_create.trim() : ""}
      cancelled={cancel === "1"}
      gid={typeof gid === "string" ? gid : null}
      onOpen={(id) => {
        // Back from the new place leaves Adding behind.
        if (router.canDismiss()) router.dismissAll();
        router.replace({ pathname: "/place/[id]", params: { id } });
      }}
      onSearch={() => router.replace("/search")}
    />
  );
}
