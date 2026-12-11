import { useNavigation, usePathname, useRouter, type Href } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, StyleSheet, View } from "react-native";

import { SideMenu, type MenuItem } from "@/components/side-menu";
import { Spinner } from "@/components/spinner";
import { TopBar } from "@/components/top-bar";
import { colors } from "@/theme";

import { doorOf } from "../access/door";
import { useProviders } from "../access/google";
import { GOOGLE, PAYMENTS_LOCKED_TABS, PLACES, isAnalytics, menuOf, newsOf, paymentsOn, placeHref, placeIdOf, tabOf, titleOf, type MenuRow } from "../access/menu";
import { isGoogleOnly, isNotYours, useBusinessIdentity, useFramePlace } from "../access/queries";
import { BIDS_BADGE_POLL_MS, useLiveBids } from "../bids/api";
import { forgetPlace, useLastPlace, writeSide } from "../access/side";
import { useBusinessT } from "../access/words";
import { AnalyticsStrip } from "../components/analytics-strip";
import { SetUpPayments } from "../components/set-up-payments";
import { PeriodPicker } from "../components/period-picker";
import { getDraft } from "../profile/draft";
import { guardLeave } from "../profile/leave";

// THE BUSINESS FRAME (docs/mobile-app/business-side.md, the web's BusinessShell on a phone): the door,
// then the top bar over the page and the side menu. It covers the guest
// tabs; Switch to Mesita closes it and the guest lands where they left.
// While it is open the app remembers Business as the side to reopen on.

export function BusinessFrame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const navigation = useNavigation();
  const pathname = usePathname();
  const providers = useProviders();
  const google = providers?.includes("google") ?? false;
  const identity = useBusinessIdentity(google);
  const door = providers === null ? null : doorOf({ signedIn: true, providers, refusedGoogleOnly: isGoogleOnly(identity.error) });
  const onGoogle = pathname === GOOGLE;

  // The side this app reopens on: Business while this frame is mounted.
  useEffect(() => {
    writeSide("business");
    return () => writeSide("mesita");
  }, []);

  const refetchIdentity = identity.refetch;
  useEffect(() => {
    if (door === "google" && !onGoogle) router.replace(GOOGLE as Href);
    if (door === "in" && onGoogle) {
      void refetchIdentity();
      router.replace("/business" as Href);
    }
  }, [door, onGoogle, router, refetchIdentity]);

  // Back to the guest side, where it was left.
  const leaveSide = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else router.replace("/");
  };

  const data = identity.data;
  const t = useBusinessT(data?.flags.business_language === true);
  const isStaff = data?.isSuperAdmin ?? false;
  const owned = (data?.places ?? []).filter((p) => p.state === "owner");
  const last = useLastPlace();
  // The URL's place, else the remembered one (while you run it, or for staff,
  // until the server says it is gone), else the first you run.
  const remembered = last && (owned.some((p) => p.place_id === last.id) || isStaff) ? last.id : null;
  const placeId = placeIdOf(pathname) ?? remembered ?? owned[0]?.place_id ?? null;
  const framePlace = useFramePlace(placeId);
  useEffect(() => {
    if (placeId && remembered === placeId && isNotYours(framePlace.error)) forgetPlace(placeId);
  }, [placeId, remembered, framePlace.error]);
  const mine = owned.find((p) => p.place_id === placeId) ?? null;
  const read = framePlace.data;
  const current =
    placeId && (read || mine || last?.id === placeId)
      ? {
          name: read?.name ?? mine?.name ?? (last?.id === placeId ? last.name : null),
          photo: read?.photo ?? mine?.photo ?? (last?.id === placeId ? last.photo : null),
          role: mine?.role ?? (read?.role === "owner" || read?.role === "editor" ? read.role : null),
        }
      : null;
  // Bids' "N live" (MESITA-6544): the light read every 30 s; a 404 (off) no badge.
  const bidsOn = data?.flags.bids === true;
  const liveBids = useLiveBids(placeId, { enabled: bidsOn, intervalMs: BIDS_BADGE_POLL_MS }).data?.live.length ?? 0;
  const creditDot = read?.creditDecision ? (read.creditDecision.decision === "approved" ? "Credit line approved" : "Credit line not approved") : null;
  // MESITA-6729: the money pages lock until Stripe charges and the Credit
  // Account is signed; Payments wears "Complete" until onboarding is done.
  const locked = read ? !paymentsOn(read.onboarding) : false;
  const menu = menuOf({
    pathname,
    placeId,
    place: current,
    isStaff,
    connectStripe: read?.connectStripe ?? false,
    creditDot,
    bidsOn,
    liveBids,
    complete: locked || read?.onboarded === false,
  });

  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  // Android Back off a place whose Profile holds a draft asks first; Discard
  // then takes the back it stood in for. The open menu's Modal takes Back.
  const onPlace = placeIdOf(pathname);
  useEffect(() => {
    if (!onPlace) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!getDraft(onPlace)) return false;
      guardLeave(t, () => (router.canGoBack() ? router.back() : leaveSide()), [onPlace]);
      return true;
    });
    return () => sub.remove();
  });
  const openTab = tabOf(pathname);
  const lockedTab = openTab !== null && PAYMENTS_LOCKED_TABS.includes(openTab);
  const go = (href: string | null) => (href ? () => router.replace(href as Href) : null);
  const item = (row: MenuRow): MenuItem => ({ ...row, onPress: go(row.href) });

  if (door === null || (door === "google" && !onGoogle)) {
    return (
      <View style={styles.wait}>
        <Spinner />
      </View>
    );
  }
  if (onGoogle) return <View style={styles.page}>{children}</View>;

  return (
    <View style={styles.page}>
      <TopBar
        title={titleOf(pathname, menu)}
        photo={menu.switcher.photo}
        placeLabel={menu.switcher.hasPlace ? `${menu.switcher.name}, switch place` : "Places"}
        news={newsOf(menu)}
        onMenu={() => setOpenOn(pathname)}
        onPlace={() => router.replace(PLACES as Href)}
      />
      {/* Analytics' pages share one name and this strip (MESITA-6735). */}
      {placeId && isAnalytics(tabOf(pathname)) ? (
        <AnalyticsStrip tab={tabOf(pathname)} bidsOn={bidsOn} locked={locked} onPick={(k) => router.replace(placeHref(placeId, k) as Href)} />
      ) : null}
      {/* MESITA-6754: one period over every Analytics page (none on a locked one). */}
      {placeId && isAnalytics(tabOf(pathname)) && !(locked && lockedTab) ? <PeriodPicker /> : null}
      <View style={styles.page}>
        {placeId && locked && lockedTab ? (
          <SetUpPayments t={t} onOpen={() => router.replace(placeHref(placeId, "payments") as Href)} />
        ) : (
          children
        )}
      </View>
      <SideMenu
        open={open}
        onClose={() => setOpenOn(null)}
        onWordmark={() => router.replace(PLACES as Href)}
        place={{ ...menu.switcher, onPress: () => router.replace(PLACES as Href) }}
        rows={menu.rows.map(item)}
        account={item(menu.account)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  wait: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.page },
});
