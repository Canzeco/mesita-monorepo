import { useRouter } from "expo-router";

import { AddCardScreen } from "@/features/settings/screens/add-card-screen";

export default function Route() {
  const router = useRouter();
  return <AddCardScreen onSaved={() => router.back()} />;
}
