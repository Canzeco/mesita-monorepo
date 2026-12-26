import { Stack } from "expo-router";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** A task with steps, on the photo: the phone, then the code. */
export default function SignInLayout() {
  return <Stack screenOptions={{ headerShown: false, statusBarStyle: "light" }} />;
}
