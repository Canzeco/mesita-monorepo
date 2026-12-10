import { Image } from "expo-image";
import { useT } from "@/lib/i18n/useT";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { FacebookTile, GoogleTile, InstagramTile, WhatsAppChannelMark } from "@/components/channel-marks";
import { Icon, PremierSeal, type IconName } from "@/components/icon";
import { RemoveSaved } from "@/components/remove-saved";
import { Skeleton } from "@/components/skeleton";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useLiveOpenState } from "@/lib/ten-minute-clock";
import { barSidePad, colors, pressedSoft, pressedStyle, radius, space, tileHeight, type as textRoles } from "@/theme";
import { buildDirectionsUrl } from "@/generated/shared/lib/maps-link";
import { formatPlacePriceChip } from "@/generated/shared/lib/place-price";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { formatCompactCount, formatDistanceKm, formatRating } from "@/generated/shared/lib/format";
import { toAmPm } from "@/generated/shared/lib/place-time";
import { profileChannelStats, type ChannelStat } from "@/generated/shared/components/place-detail/channel-stats";
import { isPremierPlace } from "@/generated/shared/premier";
import { toast } from "@/lib/toast";

import { getPlaceDetail, isMesitaPlaceId } from "../api";
import { openBusinessClaim } from "../business-url";
import { mergeMoney } from "../money-merge";
import { usePlaceMoney, useRecordView } from "../queries";
import { EmptyScreen, MenuTab } from "./menu-panel";
import { OfferRow } from "./offer-row";
import { Overview } from "./overview";
import { Reviews } from "./reviews";
import { PlaceLinkProvider, usePlaceLink } from "./place-link";
import { Social } from "./social";

type Nav = {
  onOpenMenu: (index: number) => void;
  onContact: () => void;
  onReserve: () => void;
  onOffers: () => void;
  /** The Credits box: the guest's Loyalty Card at this place. */
  onCredits: () => void;
  /** Bid Credits (MESITA-6566): the Bid screen. */
  onBid: () => void;
  onBack: () => void;
  saved: boolean;
  /** Like or unlike; false when it asked for sign-in instead and nothing changed. */
  onSave: () => boolean;
  /** Share: the system sheet with the place's link and the guest's share
   *  code, recorded once shared (the route hands in discovery's). */
  onShare: (place: { id: string; slug: string | null; name: string }) => void;
  /** The guest's one live table here (MESITA-3640), drawn where Reserve
   *  sits: "Fri Nov 13 · 9:00 PM" on the place's clock, and whether the
   *  place confirmed it. Null without one. */
  table?: { when: string; confirmed: boolean } | null;
  /** Premier's Upgrade page (MESITA-6289); a row of the dots menu since
   *  MESITA-6568 (a fifth top tile before), shown unless the place read's
   *  `can_upgrade` is false. Absent: no row. */
  onUpgrade?: () => void;
};

const TABS = ["Overview", "Reviews", "Social", "Menu"] as const;
type Tab = (typeof TABS)[number];

export function PlaceScreen({ id, center = null, ...nav }: Nav & { id: string; center?: { lat: number; lng: number } | null }) {
  const t = useT();
  // The view's answer says when it found the place mid-Enrich (MESITA-2952).
  const enriching = useRecordView(id);
  // The offer and the guest's credit, read fresh and again when it changes.
  const moneyRead = usePlaceMoney(id);
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  const merged = mergeMoney(query.data?.money, moneyRead);
  const money = merged.money;
  const place = useMemo(() => {
    const row = query.data;
    if (!row) return row;
    const running = enriching && !row.is_enriched && !row.is_enriching;
    return running || money !== row.money ? { ...row, ...(running ? { is_enriching: true } : {}), money } : row;
  }, [query.data, enriching, money]);
  if (query.isPending) return <PlaceSkeleton onBack={nav.onBack} />;
  if (query.isError) {
    return (
      <View style={styles.screen}>
        <TopBar title="" onBack={nav.onBack} />
        <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />
      </View>
    );
  }
  if (!place) {
    return (
      <View style={styles.gone}>
        <Text role="heading">{t("place.gone")}</Text>
      </View>
    );
  }
  return (
    <PlaceLinkProvider placeName={place.name || null}>
      <PlaceView place={place} center={center} moneyLoading={merged.loading} {...nav} />
    </PlaceLinkProvider>
  );
}

export function PlaceView({ place, center = null, moneyLoading = false, onOpenMenu, onContact, onReserve, onOffers, onCredits, onBid, onBack, saved, onSave, onShare, table = null, onUpgrade }: Nav & { place: PlaceDetail & { slug?: string | null }; center?: { lat: number; lng: number } | null; moneyLoading?: boolean }) {
  const t = useT();
  const pt = usePlaceT();
  const openLink = usePlaceLink();
  const [tab, setTab] = useState<Tab>("Overview");
  const [photo, setPhoto] = useState(0);
  const [drop, setDrop] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const claimable = isMesitaPlaceId(place.id);
  // Open or closed on the phone's clock, read again every ten minutes (the
  // web's useLiveOpenState); Overview's Hours reads the same.
  const live = useLiveOpenState(place);
  const shown = useMemo(() => ({ ...place, ...live }), [place, live]);
  const open = live.open_now;
  const when = open ? live.closes_at : live.opens_at;
  const price = formatPlacePriceChip({ priceRange: place.price_range, priceLevel: place.price_level, currency: place.currency });
  // The server's distance when it sent one (it never does on the phone
  // today), else from the guest's point; no number, no chip.
  const distance = place.distance_km > 0 ? place.distance_km : kmBetween(center, place);
  const stats = profileChannelStats(place);
  // A Google-only profile the Enricher is building (the web's `creating`).
  const building = place.is_enriching && !place.is_enriched;
  // The slug when it has one, and the guest's share code (share-place.ts).
  const share = () => onShare({ id: place.id, slug: place.slug || null, name: place.name });
  // Directions in Google Maps, the web's own link (lib/maps-link.ts,
  // generated): the point, else the name and address (MESITA-6373). It
  // asks first (MESITA-4448, place-link.tsx).
  const maps = () => openLink(buildDirectionsUrl(place));
  // A like says so (the web's toast); a signed-out tap opened Sign, nothing liked.
  const like = () => {
    if (onSave()) toast(t("place.saved.added", { place: place.name }));
  };

  return (
    <View style={styles.screen}>
      {/* THE TOP BAR, drawn, never the system's (MESITA-5102): 56pt, the
          name left-aligned next to the chevron (MESITA-5111). The dots
          open a small menu: Upgrade (MESITA-6568, where `can_upgrade` is
          not false), Claim this business, Cancel (the web's PlaceMoreMenu,
          MESITA-4621; Report left, MESITA-6254; back, MESITA-6292). A
          Google-only place has nothing to claim or upgrade: no dots. */}
      <TopBar title={place.name} onBack={onBack}>
        {claimable ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("place.claim.more", { place: place.name })} onPress={() => setMoreOpen(true)} style={styles.iconBtn} testID="place-more">
            <Icon strokeWidth={2.25} name="more-horizontal" size={24} />
          </Pressable>
        ) : null}
      </TopBar>
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} stickyHeaderIndices={[1]} testID="place">
        {/* The white band on the grey page (MESITA-5111): identity, facts,
            then the four black tiles, Like · Maps · Contact · Share (the
            web's ProfileActions; Upgrade moved to the dots menu,
            MESITA-6568). Not pinned — only the Mesita row (Credits,
            Reserve, Buy Credits, Bid Credits) and the tab strip stick, as on the
            web (PlaceDetailBody.tsx's PLACE_STICKY_BLOCK_CLASS wraps
            MesitaActions + PlaceTabBar, not the four tiles above them). */}
        <View style={styles.band}>
          <View style={styles.identity}>
            {place.profilePhoto ? (
              <Image source={place.profilePhoto} style={styles.avatar} contentFit="cover" />
            ) : (
              <View style={[styles.avatar, styles.avatarEmpty]}>
                <Text role="title" tone="muted">{(place.name.trim()[0] ?? "").toUpperCase()}</Text>
              </View>
            )}
            {/* The web's three counts (channel-stats.ts): Google's review
                count alone (MESITA-3430), followers for the other two, each
                hugged by its unit glyph; no number is a muted "-" under a
                faded mark (MESITA-2676). */}
            <View style={styles.stats}>
              {stats.map((stat) => (
                <Stat key={stat.key} stat={stat} />
              ))}
            </View>
          </View>
          <View style={styles.facts}>
            {/* While the Enricher builds the profile, Enriching leads the
                row: the solid emerald box, a white spinner (MESITA-2812). */}
            {place.is_enriching ? (
              <View accessibilityLiveRegion="polite" style={[styles.fact, styles.running]}>
                <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.spin}>
                  <Spinner size="sm" onInk label="Enriching" />
                </View>
                <Text role="chip" tone="onInk">Enriching</Text>
              </View>
            ) : null}
            {/* PREMIER (MESITA-5095): the cards' gold, a black edge and a
                black seal with a white tick, the word "Promoted" in ink
                (MESITA-6389, was "Premier"). */}
            {isPremierPlace(place) ? (
              <View style={[styles.fact, styles.premierFact]}>
                <PremierSeal size={16} color={colors.premierInk} check={colors.onInk} />
                <Text role="chip" tone="premierInk">{t("place.promoted")}</Text>
              </View>
            ) : null}
            {/* The web's facts (profile-summary.tsx): an outlined box, the
                coloured glyph, the words in ink — open or closed only the
                clock takes the colour (MESITA-3440). */}
            {/* The tag, never the category's emoji as text: iOS draws some
                of those as "?" (MESITA-6322). */}
            {place.category ? <Fact icon="tag" label={place.category} /> : null}
            {price ? <Fact icon="banknote" iconColor={colors.placeGreen} label={price} /> : null}
            {place.google.rating != null ? <Fact icon="star-filled" iconColor={colors.placeStar} label={place.google.count != null ? `${formatRating(place.google.rating)} (${formatCompactCount(place.google.count, false)})` : formatRating(place.google.rating) ?? ""} /> : null}
            {open !== null ? <Fact icon="clock" iconColor={open ? colors.placeGreen : colors.placeRed} label={when ? pt(open ? "stateOpenUntil" : "stateClosedUntil", { time: toAmPm(when) }) : pt(open ? "stateOpen" : "stateClosed")} /> : null}
            {/* The zone stops at 180pt (max-w-[180px] truncate). */}
            {place.zone ? <Fact icon="map-pin" iconColor={colors.zone} label={place.zone} narrow /> : null}
            {distance != null ? <Fact icon="navigation" iconColor={colors.distance} label={formatDistanceKm(distance)} /> : null}
          </View>
          <View style={styles.actions}>
            {/* Liked is a red heart with a white outline on the grey tile
                (MESITA-2635, MESITA-4408), never a red tile. */}
            <Black label={saved ? "Liked" : "Like"} icon="heart" liked={saved} onPress={() => (saved ? setDrop(true) : like())} />
            {/* The folded map, the web's (MESITA-2669): always live, the
                directions to the place (ProfileActions.tsx, MESITA-6373). */}
            <Black label="Maps" spoken={t("place.spoken.directions")} icon="map" onPress={maps} />
            {/* WhatsApp's own mark when the place has WhatsApp, else the phone. */}
            <Black label="Contact" icon="phone" whatsapp={Boolean(place.channels.whatsapp_url)} onPress={onContact} />
            <Black label="Share" icon="share-2" onPress={share} />
          </View>
        </View>
        {/* PINNED (web: PlaceDetailBody.tsx's PLACE_STICKY_BLOCK_CLASS,
            MESITA-3330): the Mesita row (offer-row.tsx) sticks to the top
            together with the tab strip, the band above it scrolling away.
            The web's selected tab is blue, with a 3px underline (tabs.tsx). */}
        <View style={styles.sticky}>
          {/* The row: 16pt sides, 16pt under, a hairline, then the strip
              with nothing between (PLACE_STICKY_ROW_CLASS). */}
          <View style={styles.stickyRow}>
            <OfferRow place={place} loading={moneyLoading} table={table} onReserve={onReserve} onOffers={onOffers} onCredits={onCredits} onBid={onBid} />
          </View>
          <View style={styles.tabs}>
            {TABS.map((name) => (
              <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: tab === name }} onPress={() => setTab(name)} style={styles.tab}>
                <Text role={tab === name ? "chipBold" : "chip"} tone={tab === name ? "tabActive" : "muted"} style={styles.tabLabel}>{name}</Text>
                {tab === name ? <View style={styles.tabLine} /> : null}
              </Pressable>
            ))}
          </View>
        </View>
        <View style={styles.tabBody}>
          {/* While the Enricher builds a Google-only profile, Overview is the
              web's one "No overview yet" screen, never boxes of what Mesita
              does not hold yet (PlaceDetailBody.tsx, MESITA-2685, 6392). */}
          {tab === "Overview" && building ? <EmptyScreen icon="store" title={pt("noOverviewTitle")} line={pt("noOverviewLine")} /> : null}
          {tab === "Overview" && !building ? <Overview place={shown} distance={distance} photo={photo} onPhoto={setPhoto} /> : null}
          {tab === "Reviews" ? <Reviews place={place} /> : null}
          {tab === "Social" ? <Social placeId={place.id} /> : null}
          {tab === "Menu" ? <MenuTab place={place} onOpen={onOpenMenu} /> : null}
        </View>
      </ScrollView>
      <RemoveSaved
        name={drop ? place.name : null}
        onCancel={() => setDrop(false)}
        onConfirm={() => {
          setDrop(false);
          if (onSave()) toast(t("place.saved.removed", { place: place.name }));
        }}
      />
      <MoreSheet
        open={moreOpen}
        placeId={place.id}
        onClose={() => setMoreOpen(false)}
        onUpgrade={onUpgrade && place.can_upgrade !== false ? () => { onUpgrade(); } : undefined}
      />
    </View>
  );
}

/** The drawn top bar (PlaceTopBar.tsx): 56pt under the status bar, 6pt
 *  sides, no hairline, the chevron, the name 16pt bold tight beside it.
 *  `loading`: a 16×160 bone where the name goes (PlaceDetailTitle's
 *  skeleton). */
function TopBar({ title, onBack, loading = false, children }: { title: string; onBack: () => void; loading?: boolean; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.top, { height: 56 + insets.top, paddingTop: insets.top }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.iconBtn}>
        <Icon strokeWidth={2.25} name="chevron-left" size={24} />
      </Pressable>
      {loading ? (
        <View style={styles.topName}>
          <Skeleton style={styles.boneTitle} />
        </View>
      ) : (
        <Text role="barTitle" numberOfLines={1} style={styles.topName}>{title}</Text>
      )}
      {children}
    </View>
  );
}

/** While the place loads, block for block the web's skeleton.tsx: the bar
 *  (a working Back, a bone for the name), the white band (the photo; per
 *  count a 24pt mark over a 16×48 number; five facts 144/80/128/96/64 wide;
 *  the four 52pt tiles), the pinned row (two tiles) over the real tab strip,
 *  inert with Overview selected, then Overview's cards: Photos,
 *  Presentation, Location, Hours, Links, Tags (MESITA-6373). */
function PlaceSkeleton({ onBack }: { onBack: () => void }) {
  const pt = usePlaceT();
  return (
    <View style={styles.screen}>
      <TopBar title="" loading onBack={onBack} />
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} accessibilityLabel={pt("loadingPlace")}>
        <View style={styles.band} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.identity}>
            <Skeleton style={styles.boneAvatar} />
            <View style={styles.stats}>
              {[0, 1, 2].map((i) => (
                <View key={i} style={styles.stat}>
                  <Skeleton style={styles.boneMark} />
                  <View style={styles.statLine}>
                    <Skeleton style={styles.boneNumber} />
                  </View>
                </View>
              ))}
            </View>
          </View>
          <View style={styles.facts}>
            {BONE_FACTS.map((width) => (
              <Skeleton key={width} style={[styles.boneFact, { width }]} />
            ))}
          </View>
          <View style={styles.actions}>
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} style={styles.boneTile} />
            ))}
          </View>
        </View>
        <View style={styles.sticky} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={[styles.stickyRow, styles.boneRow]}>
            <Skeleton style={styles.boneTile} />
            <Skeleton style={styles.boneTile} />
          </View>
          {/* The strip itself, inert: no taps, Overview selected. */}
          <View style={styles.tabs}>
            {TABS.map((name) => (
              <View key={name} accessibilityState={{ disabled: true }} style={styles.tab}>
                <Text role={name === "Overview" ? "chipBold" : "chip"} tone={name === "Overview" ? "tabActive" : "muted"} style={styles.tabLabel}>{name}</Text>
                {name === "Overview" ? <View style={styles.tabLine} /> : null}
              </View>
            ))}
          </View>
        </View>
        <View style={styles.tabBody} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <BoneCard title={64}>
            <Skeleton style={styles.boneSquare} />
          </BoneCard>
          <BoneCard title={112}>
            <BoneLines widths={["100%", "100%", "100%", "66%"]} />
          </BoneCard>
          <BoneCard title={80} meta>
            <Skeleton style={styles.boneMap} />
            <BoneLines widths={["100%", "50%"]} />
            <View style={styles.bonePair}>
              <Skeleton style={styles.boneButton} />
              <Skeleton style={styles.boneButton} />
            </View>
          </BoneCard>
          <BoneCard title={64}>
            <View style={styles.boneHours}>
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <View key={i} style={[styles.boneHoursRow, i > 0 && styles.boneHoursRule, i === 0 && styles.boneFirst, i === 6 && styles.boneLast]}>
                  <Skeleton style={styles.boneDay} />
                  <Skeleton style={styles.boneRange} />
                </View>
              ))}
            </View>
          </BoneCard>
          <BoneCard title={48}>
            <View style={styles.bonePair}>
              <Skeleton style={styles.boneButton} />
              <Skeleton style={styles.boneButton} />
            </View>
            <View style={styles.bonePair}>
              <Skeleton style={styles.boneButton} />
              <Skeleton style={styles.boneButton} />
            </View>
          </BoneCard>
          <BoneCard title={96}>
            <View style={styles.facts}>
              {BONE_TAGS.map((width) => (
                <Skeleton key={width} style={[styles.boneFact, { width }]} />
              ))}
            </View>
          </BoneCard>
        </View>
      </ScrollView>
    </View>
  );
}

/** The facts' usual widths (category · price · hours · zone · distance)
 *  and the tags' (skeleton.tsx: w-36 w-20 w-32 w-24 w-16; w-20 w-24 w-16 w-28). */
const BONE_FACTS = [144, 80, 128, 96, 64];
const BONE_TAGS = [80, 96, 64, 112];

/** A Box while it loads: the 16pt title bone on its 24pt line, and at the
 *  far end Location's 12pt distance bone. */
function BoneCard({ title, meta = false, children }: { title: number; meta?: boolean; children: ReactNode }) {
  return (
    <View style={styles.boneCard}>
      <View style={styles.boneHead}>
        <Skeleton style={[styles.boneHeadTitle, { width: title }]} />
        {meta ? <Skeleton style={styles.boneMeta} /> : null}
      </View>
      {children}
    </View>
  );
}

/** Lines of prose not yet here: a 12pt bar on each of the prose's lines. */
function BoneLines({ widths }: { widths: `${number}%`[] }) {
  return (
    <View>
      {widths.map((width, i) => (
        <View key={i} style={styles.boneLine}>
          <Skeleton style={[styles.boneBar, { width }]} />
        </View>
      ))}
    </View>
  );
}

/** The dots' menu (the web's PlaceMoreMenu, MESITA-4621; MESITA-6292):
 *  Upgrade opens Premier's Upgrade page (MESITA-6568, only with
 *  `onUpgrade`), Claim this business opens Mesita Business's claim page,
 *  Cancel closes. */
function MoreSheet({ open, placeId, onClose, onUpgrade }: { open: boolean; placeId: string; onClose: () => void; onUpgrade?: () => void }) {
  const t = useT();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      {/* THE SCRIM BEHIND THE CARD (MESITA-5994): a tap outside closes. */}
      <View style={styles.sheetScrim}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("place.claim.cancel")} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheetCard}>
          {onUpgrade ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                onClose();
                onUpgrade();
              }}
              style={({ pressed }) => [styles.sheetRow, pressed && pressedStyle]}
              testID="place-upgrade"
            >
              <View style={styles.sheetIcon}>
                <Icon name="rocket" size={20} strokeWidth={2} />
              </View>
              <View style={styles.sheetWords}>
                <Text role="strong">{t("place.claim.upgrade")}</Text>
                <Text role="small" tone="muted">{t("place.claim.upgradeSub")}</Text>
              </View>
              <Icon name="chevron-right" size={18} color={colors.muted} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="link"
            onPress={() => {
              onClose();
              openBusinessClaim(placeId);
            }}
            style={({ pressed }) => [styles.sheetRow, pressed && pressedStyle]}
            testID="place-claim"
          >
            <View style={styles.sheetIcon}>
              <Icon name="store" size={20} strokeWidth={2} />
            </View>
            <View style={styles.sheetWords}>
              <Text role="strong">{t("place.claim.title")}</Text>
              <Text role="small" tone="muted">{t("place.claim.sub")}</Text>
            </View>
            <Icon name="chevron-right" size={18} color={colors.muted} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.sheetClose}>
            <Text role="strong" tone="onInk">{t("place.claim.cancel")}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function kmBetween(center: { lat: number; lng: number } | null, place: PlaceDetail): number | null {
  if (!center || place.lat == null || place.lng == null) return null;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(place.lat - center.lat);
  const dLng = rad(place.lng - center.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(center.lat)) * Math.cos(rad(place.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return km > 0 ? Math.round(km * 10) / 10 : null;
}

/** One of the web's three counts (profile-summary-parts.tsx's
 *  ProfileStat, from channel-stats.ts): the network's 24pt tile, 6pt over
 *  one bold 16pt line, the unit glyph hugging the number on its left
 *  (MESITA-3447). No number: the mark fades and the line is a muted "-"; a
 *  screen reader hears why. */
function Stat({ stat }: { stat: ChannelStat }) {
  const t = useT();
  const none = stat.mention === true;
  const unit = stat.key === "google" ? "user-star" : "users";
  // The web's ProfileStat aria-label: "8.6K Google reviews", "115K
  // Instagram followers"; no number, "Google, not connected" (MESITA-6373).
  const why = stat.spoken === "not connected" ? "place.stat.notConnected" : stat.spoken === "no reviews" ? "place.stat.noReviews" : "place.stat.noCount";
  const spoken = none
    ? t("place.stat.none", { channel: stat.name, why: t(why) })
    : t(stat.key === "google" ? "place.stat.reviews" : "place.stat.followers", { value: stat.value, channel: stat.label });
  return (
    <View accessible accessibilityLabel={spoken} style={styles.stat}>
      {stat.key === "google" ? <GoogleTile faded={none} /> : stat.key === "instagram" ? <InstagramTile faded={none} /> : <FacebookTile faded={none} />}
      <View style={styles.statLine}>
        <Icon name={unit} size={16} strokeWidth={2.5} color={none ? colors.muted : colors.ink} />
        <Text role="statValue" tone={none ? "muted" : "ink"} numberOfLines={1}>{stat.value}</Text>
      </View>
    </View>
  );
}

/** An outlined fact (PLACE_OUTLINE_CHIP_CLASS): 30pt, an 8pt corner, a
 *  16pt glyph, 13pt semibold ink. `narrow`: the zone's 180pt cap. */
function Fact({ icon, iconColor, label, narrow = false }: { icon: IconName; iconColor?: string; label: string; narrow?: boolean }) {
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={16} strokeWidth={2} color={iconColor ?? colors.muted} />
      <Text role="chip" numberOfLines={1} style={[styles.factLabel, narrow && styles.factNarrow]}>{label}</Text>
    </View>
  );
}

/** A grey tile. Without `onPress` it is off: faded, and a tap does nothing. */
function Black({ label, spoken, icon, liked = false, whatsapp = false, onPress }: { label: string; spoken?: string; icon: "heart" | "map" | "phone" | "share-2" | "rocket"; liked?: boolean; whatsapp?: boolean; onPress?: () => void }) {
  const off = !onPress;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={icon === "heart" ? { selected: liked } : off ? { disabled: true } : undefined}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.black, off && styles.blackOff, pressed && pressedSoft]}
    >
      {whatsapp ? (
        <WhatsAppChannelMark size={18} />
      ) : liked ? (
        <View>
          <Icon name="heart" size={18} strokeWidth={2.25} color={colors.danger} fill />
          <View style={StyleSheet.absoluteFill}>
            <Icon name="heart" size={18} strokeWidth={2.25} color={colors.onInk} />
          </View>
        </View>
      ) : (
        <Icon strokeWidth={2.25} name={icon} size={18} color={colors.onInk} />
      )}
      <Text role="button" tone="onInk" numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

export function Row({ label, onPress }: { label: string; onPress?: () => void }) {
  return (
    <Pressable disabled={!onPress} onPress={onPress} style={({ pressed }) => [styles.row, pressed && onPress && pressedStyle]}>
      <Text role="body">{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The grey page, a white band and white cards sit on it (MESITA-5111).
  screen: { flex: 1, backgroundColor: colors.page },
  fill: { flex: 1 },
  gone: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl },
  content: { paddingBottom: space.lg },
  // The drawn top bar, the web's 56pt (PlaceTopBar.tsx h-14; MESITA-5111).
  top: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: barSidePad, height: 56, backgroundColor: colors.paper },
  // Left-aligned, next to the chevron (PlaceDetailTitle.tsx; MESITA-5111).
  topName: { flex: 1, textAlign: "left" },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  // The white band (PROFILE_SUMMARY_BAND_CLASS: p-4 pb-2, 16pt between
  // its groups).
  band: { backgroundColor: colors.paper, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm, gap: space.lg },
  // The web's sticky block (PLACE_STICKY_BLOCK_CLASS): Credits/Reserve/
  // Offers pinned together with the tab strip, the band above scrolling
  // away (MESITA-3330, MESITA-5111).
  sticky: { backgroundColor: colors.paper },
  stickyRow: { paddingHorizontal: space.lg, paddingBottom: space.lg, gap: space.sm, borderBottomWidth: 1, borderColor: colors.border },
  // The photo, then the three counts, 12pt apart (PROFILE_IDENTITY_ROW_CLASS).
  identity: { flexDirection: "row", alignItems: "center", gap: space.md },
  // The web's 88pt circle with a hairline (profile-summary-parts.tsx).
  avatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.fill },
  avatarEmpty: { alignItems: "center", justifyContent: "center" },
  stats: { flex: 1, minWidth: 0, flexDirection: "row", gap: space.sm },
  stat: { flex: 1, minWidth: 0, alignItems: "center", gap: 6 },
  statLine: { height: 24, flexDirection: "row", alignItems: "center", gap: 2 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  fact: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: 10, maxWidth: "100%" },
  factLabel: { flexShrink: 1 },
  factNarrow: { maxWidth: 180 },
  // Enriching is solid emerald (MESITA-2812), the spinner 14pt.
  running: { backgroundColor: colors.enriching, borderColor: colors.enriching },
  spin: { width: 14, height: 14, alignItems: "center", justifyContent: "center", transform: [{ scale: 14 / 16 }] },
  premierFact: { backgroundColor: colors.premierGold, borderColor: colors.premierInk },
  actions: { flexDirection: "row", gap: space.sm },
  // The web's 52pt dark-grey tile (ProfileActions.tsx h-13 rounded-lg).
  black: { flex: 1, minWidth: 0, backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 },
  blackOff: { opacity: 0.5 },
  // The loading bones, in the page's own sizes (skeleton.tsx).
  boneTitle: { width: 160, height: 16 },
  boneAvatar: { width: 88, height: 88, borderRadius: 44 },
  boneMark: { width: 24, height: 24 },
  boneNumber: { width: 48, height: 16 },
  boneFact: { height: 30 },
  boneTile: { flex: 1, height: tileHeight },
  boneRow: { flexDirection: "row" },
  boneCard: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: space.lg, gap: space.md },
  boneHead: { height: 24, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md },
  boneHeadTitle: { height: 16 },
  boneMeta: { width: 40, height: 12 },
  boneSquare: { width: "100%", aspectRatio: 1 },
  boneMap: { height: 144, backgroundColor: colors.mapLoading },
  boneLine: { height: textRoles.prose.lineHeight, justifyContent: "center" },
  boneBar: { height: 12 },
  bonePair: { flexDirection: "row", gap: space.sm },
  boneButton: { flex: 1, height: 44 },
  boneHours: { backgroundColor: colors.fill, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md },
  boneHoursRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.sm },
  boneHoursRule: { borderTopWidth: 1, borderColor: colors.border },
  boneFirst: { paddingTop: 0 },
  boneLast: { paddingBottom: 0 },
  boneDay: { width: 80, height: 12 },
  boneRange: { width: 96, height: 12 },
  // The strip (tabs.tsx): four equal columns inside 4pt sides, a hairline
  // under; the selected one bold blue over a 3pt underline its full width.
  tabs: { flexDirection: "row", backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border, paddingHorizontal: 4 },
  tab: { flex: 1, alignItems: "center", justifyContent: "center", paddingVertical: space.md, paddingHorizontal: 2 },
  tabLabel: { letterSpacing: 0.325 },
  tabLine: { position: "absolute", left: 0, right: 0, bottom: -1, height: 3, backgroundColor: colors.tabActive },
  // The tab's boxes: 16pt sides, 16pt under the strip, 12pt apart
  // (PlaceDetailBody's px-4 gap-3 + the block's mb-1).
  tabBody: { backgroundColor: colors.page, paddingHorizontal: space.lg, paddingTop: space.lg, gap: space.md },
  hero: { height: 240, backgroundColor: colors.fill },
  count: { position: "absolute", right: space.md, top: space.md, backgroundColor: colors.scrim, borderRadius: 999, paddingHorizontal: space.sm, paddingVertical: 2 },
  block: { paddingHorizontal: space.lg, gap: space.xs },
  row: { paddingVertical: space.md, borderBottomWidth: 1, borderColor: colors.border },
  sheetScrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: "flex-end", padding: space.lg },
  sheetCard: { backgroundColor: colors.paper, borderRadius: radius["2xl"], padding: space.lg, gap: space.sm },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 56, paddingVertical: space.sm },
  sheetIcon: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  sheetWords: { flex: 1, minWidth: 0 },
  sheetClose: { minHeight: 48, borderRadius: 24, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center", marginTop: space.sm },
});
