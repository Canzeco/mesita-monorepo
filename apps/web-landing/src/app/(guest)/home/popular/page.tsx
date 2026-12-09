import type { Metadata } from "next";
import { HomeScreen } from "@/components/guest/home/HomeScreen";

// HOME › POPULAR (MESITA-6436): Home opened on the Popular lens. Behind
// GUEST_WEB through the group's layout.
export const metadata: Metadata = {
  title: "Popular",
  alternates: { canonical: "/home/popular" },
};

export default function HomePopularPage() {
  return <HomeScreen lens="all" />;
}
