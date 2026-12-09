import { titledMetadata } from "@/lib/request-language";
import { HomeScreen } from "@/components/guest/home/HomeScreen";

// HOME › POPULAR (MESITA-6436): Home opened on the Popular lens. Behind
// GUEST_WEB through the group's layout.
// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("popular", {
  alternates: { canonical: "/home/popular" },
});

export default function HomePopularPage() {
  return <HomeScreen lens="all" />;
}
