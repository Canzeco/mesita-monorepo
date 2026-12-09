import type { Metadata } from "next";
import { HomeScreen } from "@/components/guest/home/HomeScreen";

// HOME › NEARBY (MESITA-6436): the same screen as `/`, opened on its lens.
// Behind GUEST_WEB through the group's layout.
export const metadata: Metadata = {
  title: "Nearby",
  alternates: { canonical: "/home/nearby" },
};

export default function HomeNearbyPage() {
  return <HomeScreen lens="near" />;
}
