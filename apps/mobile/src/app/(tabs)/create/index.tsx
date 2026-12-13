import { useRouter } from "expo-router";

import { AddPlaceScreen } from "@/features/place/screens/add-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

// CREATE, A TAB (MESITA-6826, Pato 2026-12-13: "in mobile version use
// (create, discover, sign)"): the signed-out bar's first tab is the same
// Create a place screen Search's Add opens at /place/add, with nothing typed.
export default function Route() {
  const router = useRouter();
  return (
    <AddPlaceScreen
      ownHeader
      autoFocus={false}
      onSignIn={() => router.push("/sign-in")}
      onCreated={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
    />
  );
}
