import { titledMetadata } from "@/lib/request-language";
import { HomeScreen } from "@/components/guest/home/HomeScreen";

// HOME › NEARBY (MESITA-6436): the same screen as `/`, opened on its lens.
// Behind GUEST_WEB through the group's layout.
// The title in the request's language (MESITA-6456).
export const generateMetadata = titledMetadata("nearby", {
  alternates: { canonical: "/home/nearby" },
});

export default function HomeNearbyPage() {
  return <HomeScreen lens="near" />;
}
