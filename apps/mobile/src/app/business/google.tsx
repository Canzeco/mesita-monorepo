import { useNavigation, useRouter } from "expo-router";

import { signInAsBusiness, signOut } from "@/features/auth";
import { GoogleScreen } from "@/features/business/screens/google-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  const navigation = useNavigation();
  return (
    <GoogleScreen
      onSignInInstead={() => {
        void signOut().then(() => signInAsBusiness());
      }}
      onBack={() => {
        // The Business screen itself is the root stack's: close it.
        const parent = navigation.getParent();
        if (parent?.canGoBack()) parent.goBack();
        else router.replace("/");
      }}
    />
  );
}
