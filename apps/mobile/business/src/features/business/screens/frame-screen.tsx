import { Redirect, useNavigation, usePathname, useRouter, type Href } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { BackHandler, ScrollView, StyleSheet, View } from "react-native";

import { PaletteProvider } from "@/components/palette";
import { SideMenu, type MenuItem } from "@/components/side-menu";
import { useAuthMetadata } from "@/features/auth";
import { Spinner } from "@/components/spinner";
import { TopBar } from "@/components/top-bar";
import { businessColors as colors, space } from "@/theme";

import { doorOf } from "../access/door";
import { useProviders } from "../access/google";
import { ACTIVITY_META, GOOGLE, PAYMENTS_LOCKED_TABS, PLACES, TAB_META, initialsOf, isPerformance, menuOf, newsOf, placeHref, placeIdOf, tabOf, tabOn, titleOf, type MenuRow } from "../access/menu";
import { isGoogleOnly, isNotYours, useBusinessIdentity, useCapabilities, useFramePlace, useHearCapabilityOff } from "../access/queries";
import { BIDS_BADGE_POLL_MS, useLiveBids } from "../bids/api";
import { forgetPlace, useLastPlace } from "../access/side";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { SetUpPayments } from "../components/set-up-payments";
import { guardLeave, unsavedPlaces } from "../profile/leave";

// THE BUSINESS FRAME (docs/mobile-app/business-side.md, the web's BusinessShell on a phone): the door,
// then the top bar over the page and the side menu. It is the whole of the
// Mesita Business app (docs/mobile-app/two-apps.md). Everything inside wears
// the web console's colours (MESITA-6782).

export function BusinessFrame({ children }: { children: ReactNode }) {
  return (
    <PaletteProvider value={colors}>
      <Frame>{children}</Frame>
    </PaletteProvider>
  );
}

function Frame({ children }: { children: ReactNode }) {
  const router = useRouter();
  const navigation = useNavigation();
  const pathname = usePathname();
  const providers = useProviders();
  const google = providers?.includes("google") ?? false;
  const identity = useBusinessIdentity(google);
  useHearCapabilityOff();
  const door = providers === null ? null : doorOf({ signedIn: true, providers, refusedGoogleOnly: isGoogleOnly(identity.error) });
  const onGoogle = pathname === GOOGLE;

  const refetchIdentity = identity.refetch;
  useEffect(() => {
    if (door === "google" && !onGoogle) router.replace(GOOGLE as Href);
    if (door === "in" && onGoogle) {
      void refetchIdentity();
      router.replace("/business" as Href);
    }
  }, [door, onGoogle, router, refetchIdentity]);

  // Back off the first page leaves the app, as Android's Back does anywhere.
  const leaveSide = () => {
    if (navigation.canGoBack()) navigation.goBack();
    else BackHandler.exitApp();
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
          role: mine?.role ?? (read?.role === "owner" || read?.role === "editor" || read?.role === "viewer" ? read.role : null),
        }
      : null;
  // The live count on Activity (MESITA-6544): the light read every 30 s; a 404
  // (off) no count. Activity › Bids polls the same read itself, faster.
  const bidsOn = data?.flags.bids === true;
  const capabilities = useCapabilities(placeId);
  const onBids = tabOf(pathname) === "past-bids";
  const liveBids = useLiveBids(placeId, { enabled: bidsOn, intervalMs: BIDS_BADGE_POLL_MS, paused: onBids }).data?.live.length ?? 0;
  const creditDot = read?.creditDecision ? (read.creditDecision.decision === "approved" ? "Credit line approved" : "Credit line not approved") : null;
  // MESITA-7102: payments were never turned on here: Activity's Bids and money lists are locked and
  // Commerce wears "Activate". An unread place counts as on.
  const locked = read?.onboarded === false;
  // The Account row's face (MESITA-6846): Google's photo, else the initials
  // of Google's name or of the email.
  const meta = useAuthMetadata();
  const text = (k: string) => (typeof meta?.[k] === "string" && meta[k] ? (meta[k] as string) : null);
  const face = { photo: text("avatar_url") ?? text("picture"), initials: initialsOf(text("full_name") ?? text("name"), data?.email ?? text("email")) };
  const menu = menuOf({
    face,
    person: text("full_name") ?? text("name") ?? data?.email ?? text("email"),
    hasPlaces: owned.length > 0,
    pathname,
    placeId,
    place: current,
    isStaff,
    connectStripe: read?.connectStripe ?? false,
    creditDot,
    liveBids,
    locked,
    capabilities,
  });

  const [openOn, setOpenOn] = useState<string | null>(null);
  const open = openOn === pathname;

  // Android Back off a place whose Profile or Rewards holds a draft asks first; Discard
  // then takes the back it stood in for. The open menu's Modal takes Back.
  const onPlace = placeIdOf(pathname);
  useEffect(() => {
    if (!onPlace) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!unsavedPlaces().includes(onPlace)) return false;
      guardLeave(t, () => (router.canGoBack() ? router.back() : leaveSide()), [onPlace]);
      return true;
    });
    return () => sub.remove();
  });
  const openTab = tabOf(pathname);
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
  // MESITA-7700: a page whose capability is off does not exist. Its address
  // (a link, an old bookmark) opens the place's first page, as an off flag's
  // does (past-bids-screen); Customers is there for every place. Rewards is off
  // until the identity says otherwise, so its address waits for that answer.
  if (onPlace && openTab && !tabOn(openTab, capabilities) && !data && !identity.isError)
    return (
      <View style={styles.wait}>
        <Spinner />
      </View>
    );
  if (onPlace && openTab && !tabOn(openTab, capabilities)) return <Redirect href={placeHref(onPlace, "customers") as Href} />;
  // The same for a page behind a flag that is off (MESITA-7762): here, before
  // the locked panel below, which would draw it without its screen.
  if (onPlace && data && ((openTab === "past-bids" && !bidsOn) || (openTab === "advances" && data.flags.special_vouchers !== true)))
    return <Redirect href={placeHref(onPlace, "customers") as Href} />;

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
      <View style={styles.page}>
        {placeId && locked && openTab && PAYMENTS_LOCKED_TABS.includes(openTab) ? (
          <ScrollView style={styles.page} contentContainerStyle={styles.locked}>
            <PageHead title={(isPerformance(openTab) ? ACTIVITY_META : TAB_META[openTab]).label} sub={t(`tabs.${TAB_META[openTab].line}`)} />
            <SetUpPayments t={t} onOpen={() => router.replace(placeHref(placeId, "payments") as Href)} />
          </ScrollView>
        ) : (
          children
        )}
      </View>
      <SideMenu
        open={open}
        onClose={() => setOpenOn(null)}
        onWordmark={() => router.replace(PLACES as Href)}
        place={{ ...menu.switcher, onPress: () => router.replace(menu.switcher.href as Href) }}
        rows={menu.rows.map(item)}
        account={item(menu.account)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  locked: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  wait: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.page },
});
