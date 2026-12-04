import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";

import { useMemberPush } from "@/features/auth";
import { HomeScreen } from "@/features/discovery/screens/home-screen";
import { FeedScreen } from "@/features/social/screens/feed-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

export default function Route() {
  const router = useRouter();
  // Reserve, Offers, Add a place and a person ask a guest without an account
  // to sign in first (MESITA-5511).
  const memberPush = useMemberPush();
  const welcome = useCallback(() => router.push("/welcome"), [router]);
  // Menu wears its open state while the Categories window is up.
  const [menuOpen, setMenuOpen] = useState(false);
  useFocusEffect(useCallback(() => setMenuOpen(false), []));
  return (
    <HomeScreen
      onOpenPlace={(placeId) => router.push({ pathname: "/place/[id]", params: { id: placeId } })}
      onReserve={(placeId) => memberPush(`/reserve/${encodeURIComponent(placeId)}`)}
      onOffers={(placeId) => memberPush(`/place/${encodeURIComponent(placeId)}/offers`)}
      onChooseLocation={() => router.push("/location")}
      onMenu={() => {
        setMenuOpen(true);
        router.push("/categories");
      }}
      menuOpen={menuOpen}
      onAdd={(at) => memberPush(at ? `/place/add?${new URLSearchParams({ lat: String(at.lat), lng: String(at.lng) }).toString()}` : "/place/add")}
      onWelcome={welcome}
      // Social is a chip: the feed under Home's own header and strip.
      social={
        <FeedScreen
          onOpen={(item) =>
            memberPush(`/social/person?${new URLSearchParams({ placeId: item.placeId, kind: item.kind, at: item.at }).toString()}`)
          }
          onOpenPlace={(id) => router.push({ pathname: "/place/[id]", params: { id } })}
          onFix={() => router.push("/me/profile")}
        />
      }
    />
  );
}
