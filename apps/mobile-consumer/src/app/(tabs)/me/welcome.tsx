import { useRouter } from "expo-router";

import { WelcomeListScreen } from "@/features/settings/screens/welcome-list-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  return (
    <WelcomeListScreen
      nav={{
        phone: () => router.push("/me/phone"),
        instagram: () => router.push("/me/instagram"),
        photo: () => router.push("/me/profile"),
      }}
    />
  );
}
