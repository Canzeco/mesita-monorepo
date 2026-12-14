import { useNavigation } from "expo-router";

import { SaveAddressScreen } from "@/features/discovery/screens/save-address-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const navigation = useNavigation();
  // Saved and chosen: leave the Location pages altogether, back to Home or
  // Search (the parent is the app's root stack).
  return <SaveAddressScreen onDone={() => navigation.getParent()?.goBack()} />;
}
