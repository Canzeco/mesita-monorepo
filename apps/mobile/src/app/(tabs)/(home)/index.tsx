import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { useMemberPush } from "@/features/auth";
import { useActiveLocation } from "@/features/discovery";
import { HomeScreen } from "@/features/discovery/screens/home-screen";
import { useLiveTables, whenLine } from "@/features/reservations";
import { FeedScreen } from "@/features/social/screens/feed-screen";

export { RouteError as ErrorBoundary } from "@/features/auth";

/** The lenses a link can ask (the web's /home/nearby, /home/popular, /home/social). */
const LENSES = new Set(["nearby", "popular", "social"] as const);
type LinkLens = typeof LENSES extends Set<infer L> ? L : never;
const isLens = (v: unknown): v is LinkLens => typeof v === "string" && LENSES.has(v as LinkLens);

export default function Route() {
  const router = useRouter();
  // Reserve, Offers, Add a place and a person ask a guest without an account
  // to sign in first (MESITA-5511).
  const memberPush = useMemberPush();
  const welcome = useCallback(() => router.push("/welcome"), [router]);
  // Menu wears its open state while the Categories window is up.
  const [menuOpen, setMenuOpen] = useState(false);
  useFocusEffect(useCallback(() => setMenuOpen(false), []));
  // A link's lens (`/?lens=social`, from links.ts) is the segment asked.
  const { lens } = useLocalSearchParams<{ lens?: string }>();
  const { selectLens } = useActiveLocation();
  useEffect(() => {
    if (isLens(lens)) selectLens(lens);
  }, [lens, selectLens]);
  // The guest's live tables: a card's Reserve says its status (MESITA-4453).
  const live = useLiveTables();
  const tables = useMemo(
    () => new Map([...live].map(([placeId, t]) => [placeId, { label: t.label, when: whenLine(t.when, t.timezone) }])),
    [live],
  );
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
      onReferrals={() => memberPush("/me/partners")}
      onUpgrade={() => memberPush("/place/upgrade")}
      onWelcome={welcome}
      tables={tables}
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
