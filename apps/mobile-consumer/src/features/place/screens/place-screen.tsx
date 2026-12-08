import { Image } from "expo-image";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useT } from "@/lib/i18n/useT";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ErrorState } from "@/components/error-state";
import { FacebookTile, GoogleTile, InstagramTile, WhatsAppChannelMark } from "@/components/channel-marks";
import { Icon, type IconName } from "@/components/icon";
import { RemoveSaved } from "@/components/remove-saved";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, pressedStyle, radius, space, tileHeight } from "@/theme";
import { formatPlacePriceChip } from "@/generated/shared/lib/place-price";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { formatCompactCount, formatDistanceKm, formatRating } from "@/generated/shared/lib/format";
import { toAmPm } from "@/generated/shared/lib/place-time";
import { DEFAULT_CURRENCY, moneyLabel } from "@/generated/shared/lib/money";
import { rowOfferSlides } from "@/generated/shared/lib/offers";
import { reserveTimes } from "@/generated/shared/lib/reserve-times";
import { toast } from "@/lib/toast";

import { openExternal } from "@/lib/open-external";

import { getPlaceDetail, isMesitaPlaceId } from "../api";
import { businessClaimHref } from "../business-url";
import { usePlaceMoney, useRecordView } from "../queries";
import { MenuTab } from "./menu-panel";
import { Overview } from "./overview";
import { Reviews } from "./reviews";
import { PlaceLinkProvider, usePlaceLink } from "./place-link";
import { Social } from "./social";

type Nav = {
  onMenu: () => void;
  onOpenMenu: (index: number) => void;
  onContact: () => void;
  onReserve: () => void;
  onOffers: () => void;
  /** The Credits box: the guest's Loyalty Card at this place. */
  onCredits: () => void;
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
  /** Premier's Upgrade page (MESITA-6289); the tile shows unless the
   *  place read's `can_upgrade` is false. Absent: no tile. */
  onUpgrade?: () => void;
};

const TABS = ["Overview", "Reviews", "Social", "Menu"] as const;
type Tab = (typeof TABS)[number];

export function PlaceScreen({ id, center = null, ...nav }: Nav & { id: string; center?: { lat: number; lng: number } | null }) {
  const t = useT();
  const insets = useSafeAreaInsets();
  // The view's answer says when it found the place mid-Enrich (MESITA-2952).
  const enriching = useRecordView(id);
  // The offer and the guest's credit, read fresh and again when it changes.
  const money = usePlaceMoney(id);
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  const place = useMemo(() => {
    const row = query.data;
    if (!row) return row;
    const running = enriching && !row.is_enriched && !row.is_enriching;
    return running || money ? { ...row, ...(running ? { is_enriching: true } : {}), ...(money ? { money } : {}) } : row;
  }, [query.data, enriching, money]);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) {
    return (
      <View style={[styles.fill, { paddingTop: insets.top }]}>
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
      <PlaceView place={place} center={center} {...nav} />
    </PlaceLinkProvider>
  );
}

export function PlaceView({ place, center = null, onMenu, onOpenMenu, onContact, onReserve, onOffers, onCredits, onBack, saved, onSave, onShare, table = null, onUpgrade }: Nav & { place: PlaceDetail & { slug?: string | null }; center?: { lat: number; lng: number } | null }) {
  const t = useT();
  const openLink = usePlaceLink();
  const insets = useSafeAreaInsets();
  const [tab, setTab] = useState<Tab>("Overview");
  const [photo, setPhoto] = useState(0);
  const [drop, setDrop] = useState(false);
  const [off, setOff] = useState<"reserve" | "offers" | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const claimable = isMesitaPlaceId(place.id);
  const open = place.open_now;
  const when = open ? place.closes_at : place.opens_at;
  const price = formatPlacePriceChip({ priceRange: place.price_range, priceLevel: place.price_level, currency: place.currency });
  const distance = kmBetween(center, place);
  const reserveOn = place.reservations_enabled === true;
  const offersOn = (place.money?.sell.length ?? 0) > 0;
  const { tick, tenMin } = useRowTick();
  const times = useMemo(() => (reserveOn && tenMin !== null ? reserveTimes(place, tenMin * TEN_MIN) : []), [place, reserveOn, tenMin]);
  const offers = useMemo(() => rowOfferSlides(place.money), [place.money]);
  // The web's row beat (offer-slides.tsx): each box changes every 2s, Reserve
  // on the even ticks and Offers on the odd, a second apart.
  const time = times.length > 0 ? times[Math.floor(tick / 2) % times.length] : null;
  // EVERY VOUCHER TURNS (MESITA-5163); one alone holds still.
  const offer = offers.length > 1 ? offers[Math.floor((tick + 1) / 2) % offers.length] : (offers[0] ?? null);
  const creditCents = place.money?.balance?.spendable_cents ?? 0;
  const credits = moneyLabel(creditCents, place.money?.currency || place.currency || DEFAULT_CURRENCY);
  // The slug when it has one, and the guest's share code (share-place.ts).
  const share = () => onShare({ id: place.id, slug: place.slug || null, name: place.name });
  // Google Maps asks first (MESITA-4448, place-link.tsx).
  const maps = () => {
    if (place.lat == null || place.lng == null) return;
    openLink(`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`);
  };
  // A like says so (the web's toast); a signed-out tap opened Sign, nothing liked.
  const like = () => {
    if (onSave()) toast(t("place.saved.added", { place: place.name }));
  };
  // The live table's half: "Fri Nov 13 · 9:00 PM" → Fri over 9:00 PM.
  const tableParts = table ? table.when.split(" · ") : [];
  const tableDay = tableParts[0]?.split(" ")[0] ?? "";
  const tableTime = tableParts[1] ?? tableParts[0] ?? "";

  return (
    <View style={styles.screen}>
      {/* THE TOP BAR, drawn, never the system's (MESITA-5102): 56pt, the
          name left-aligned next to the chevron (MESITA-5111). The dots
          open a small menu: Claim this business, Cancel (the web's
          PlaceMoreMenu, MESITA-4621; Report left, MESITA-6254; back,
          MESITA-6292). A Google-only place has nothing to claim: no dots. */}
      {/* Under the status bar, never behind it (MESITA-5435). */}
      <View style={[styles.top, { height: 56 + insets.top, paddingTop: insets.top }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.iconBtn}>
          <Icon strokeWidth={2.25} name="arrow-left" size={22} />
        </Pressable>
        <Text role="strong" numberOfLines={1} style={styles.topName}>{place.name}</Text>
        {claimable ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("place.claim.more", { place: place.name })} onPress={() => setMoreOpen(true)} style={styles.iconBtn} testID="place-more">
            <Icon strokeWidth={2.25} name="more-horizontal" size={22} />
          </Pressable>
        ) : null}
      </View>
      <ScrollView style={styles.fill} contentContainerStyle={styles.content} stickyHeaderIndices={[1]} testID="place">
        {/* The white band on the grey page (MESITA-5111): identity, facts,
            then the black tiles, Upgrade the last of them unless the place
            read's `can_upgrade` is false (MESITA-6289, the web's
            ProfileActions). Not pinned — only the Mesita row
            (Credits, Reserve, Offers) and the tab strip stick, as on the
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
              <Stat mark={(faded) => <View style={faded ? styles.faded : null}><GoogleTile /></View>} unit="user-star" value={place.google.count != null ? formatCompactCount(place.google.count, false) : null} />
              <Stat mark={(faded) => <InstagramTile faded={faded} />} unit="users" value={place.instagram.followers != null ? formatCompactCount(place.instagram.followers, false) : null} />
              <Stat mark={(faded) => <FacebookTile faded={faded} />} unit="users" value={place.facebook.followers != null ? formatCompactCount(place.facebook.followers, false) : null} />
            </View>
          </View>
          <View style={styles.facts}>
            {/* While the Enricher builds the profile, Enriching leads the row (MESITA-451/2812). */}
            {place.is_enriching ? (
              <View style={[styles.fact, styles.running]}>
                <Text role="chip" tone="onInk">Enriching</Text>
              </View>
            ) : null}
            {/* The web's facts (profile-summary.tsx): an outlined box, the
                coloured glyph, the words in ink — open or closed only the
                clock takes the colour (MESITA-3440). */}
            {/* The tag, never the category's emoji as text: iOS draws some
                of those as "?" (MESITA-6322). */}
            {place.category ? <Fact icon="tag" label={place.category} /> : null}
            {price ? <Fact icon="banknote" iconColor={colors.open} label={price} /> : null}
            {place.google.rating != null ? <Fact icon="star-filled" iconColor={colors.star} label={place.google.count != null ? `${formatRating(place.google.rating)} (${formatCompactCount(place.google.count, false)})` : formatRating(place.google.rating) ?? ""} /> : null}
            {open !== null ? <Fact icon="clock" iconColor={open ? colors.open : colors.closed} label={when ? t(open ? "place.hours.openUntil" : "place.hours.closedUntil", { time: toAmPm(when) }) : t(open ? "place.hours.open" : "place.hours.closed")} /> : null}
            {place.zone ? <Fact icon="map-pin" iconColor={colors.zone} label={place.zone} /> : null}
            {distance != null ? <Fact icon="navigation" iconColor={colors.distance} label={formatDistanceKm(distance)} /> : null}
          </View>
          <View style={styles.actions}>
            {/* Liked is a red heart with a white outline on the grey tile
                (MESITA-2635, MESITA-4408), never a red tile. */}
            <Black label={saved ? "Liked" : "Like"} icon="heart" liked={saved} onPress={() => (saved ? setDrop(true) : like())} />
            {/* The folded map, the web's (MESITA-2669). No point, no Maps
                (MESITA-5994): the tile never does nothing. */}
            {place.lat != null && place.lng != null ? <Black label="Maps" icon="map" onPress={maps} /> : null}
            {/* WhatsApp's own mark when the place has WhatsApp, else the phone. */}
            <Black label="Contact" icon="phone" whatsapp={Boolean(place.channels.whatsapp_url)} onPress={onContact} />
            <Black label="Share" icon="share-2" onPress={share} />
            {onUpgrade && place.can_upgrade !== false ? <Black label="Upgrade" icon="rocket" onPress={onUpgrade} /> : null}
          </View>
        </View>
        {/* PINNED (web: PlaceDetailBody.tsx's PLACE_STICKY_BLOCK_CLASS,
            MESITA-3330 "the dark buttons must not be scrollable, those stuck
            at the top" — that's this row, not the four tiles above): the
            Mesita row (Credits when present, then Reserve · Offers) sticks
            to the top together with the tab strip, the band above it
            scrolling away. Credits is one long row, drawn only with credit
            here; Reserve and Offers are halves, every tile the web's 52pt
            dark grey (MESITA-5157, MESITA-5163, MESITA-5111). Offers' box:
            "PREPAY MX$200" small over "+20% Bonus", turning through every
            voucher (MESITA-5168). The web's selected tab is blue, with a
            3px underline (tabs.tsx). */}
        <View style={styles.sticky}>
          {/* The row: 16pt sides, 16pt under, a hairline, then the strip
              with nothing between (PLACE_STICKY_ROW_CLASS). */}
          <View style={styles.stickyRow}>
          {creditCents > 0 ? (
            <View style={styles.split}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("place.creditsLabel", { amount: credits })}
                onPress={onCredits}
                style={({ pressed }) => [styles.creditsRow, pressed && pressedStyle]}
              >
                {/* The glyph over the word, as Reserve and Offers (MESITA-5247, the web's). */}
                <View style={styles.halfLead}>
                  <Icon strokeWidth={2.25} name="wallet" size={18} color={colors.onInk} />
                  <Text role="button" tone="onInk" numberOfLines={1}>Credits</Text>
                </View>
                <View style={[styles.chip, styles.creditsChip]}>
                  <Text role="tileValue" tone="ink" numberOfLines={1} adjustsFontSizeToFit>{credits}</Text>
                </View>
              </Pressable>
            </View>
          ) : null}
          <View style={styles.split}>
            {table ? (
              // THE GUEST'S TABLE HERE (MESITA-3640/4435, the web's
              // TableTile): where Reserve sits, Booked or Booking over the
              // glyph, the day small over the time in the red box; a tap
              // opens Reserve, which lists it to change or cancel.
              <Third
                icon={table.confirmed ? "check-circle-2" : "clock"}
                word={table.confirmed ? "Booked" : "Booking"}
                label={t("place.spoken.yourTable", { state: table.confirmed ? "Booked" : "Booking", when: table.when })}
                onPress={onReserve}
                chip={styles.reserveChip}
                tone="onInk"
                lead={tableDay}
                value={tableTime}
              />
            ) : (
              <Third
                icon="calendar-check"
                word="Reserve"
                label={reserveOn ? (time ? t("place.spoken.reserveFrom", { day: time.day, time: time.time }) : t("place.spoken.reserve")) : t("place.spoken.reserveOff")}
                onPress={() => (reserveOn ? onReserve() : setOff("reserve"))}
                chip={reserveOn ? styles.reserveChip : styles.offChip}
                tone={reserveOn ? "onInk" : "onInkSoft"}
                lead={time?.day}
                value={reserveOn ? (time?.time ?? "") : "Off"}
              />
            )}
            <Third
              icon="tag"
              word="Offers"
              label={offersOn ? `Offers${offer ? `: ${offer.boxWords ?? offer.spoken}` : ""}` : t("place.spoken.offersOff")}
              onPress={() => (offersOn ? onOffers() : setOff("offers"))}
              chip={offer ? styles.prepayChip : styles.offChip}
              tone={offer ? "onPrepay" : "onInkSoft"}
              lead={offer?.lead || undefined}
              value={offer ? offer.pillShort : offersOn ? "" : "Off"}
            />
          </View>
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
          {tab === "Overview" ? <Overview place={place} photo={photo} onPhoto={setPhoto} /> : null}
          {tab === "Reviews" ? <Reviews place={place} /> : null}
          {tab === "Social" ? <Social placeId={place.id} /> : null}
          {tab === "Menu" ? <MenuTab place={place} onMenu={onMenu} onOpen={onOpenMenu} /> : null}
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
      <OffSheet kind={off} onClose={() => setOff(null)} />
      <MoreSheet open={moreOpen} placeId={place.id} onClose={() => setMoreOpen(false)} />
    </View>
  );
}

/** The dots' menu (the web's PlaceMoreMenu, MESITA-4621; MESITA-6292):
 *  Claim this business opens Mesita Business's claim page, Cancel closes. */
function MoreSheet({ open, placeId, onClose }: { open: boolean; placeId: string; onClose: () => void }) {
  const t = useT();
  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      {/* THE SCRIM BEHIND THE CARD (MESITA-5994): a tap outside closes. */}
      <View style={styles.sheetScrim}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("place.claim.cancel")} style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheetCard}>
          <Pressable
            accessibilityRole="link"
            onPress={() => {
              onClose();
              void openExternal(businessClaimHref(placeId));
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
 *  ProfileStat): the network's 24pt tile, 6pt over one bold 16pt line, the
 *  unit glyph hugging the number on its left (MESITA-3447). */
function Stat({ mark, unit, value }: { mark: (faded: boolean) => ReactNode; unit: "user-star" | "users"; value: string | null }) {
  const none = value == null;
  return (
    <View style={styles.stat}>
      {mark(none)}
      <View style={styles.statLine}>
        <Icon name={unit} size={16} strokeWidth={2.5} color={none ? colors.muted : colors.ink} />
        <Text role="statValue" tone={none ? "muted" : "ink"} numberOfLines={1}>{value ?? "-"}</Text>
      </View>
    </View>
  );
}

/** An outlined fact (PLACE_OUTLINE_CHIP_CLASS): 30pt, an 8pt corner, a
 *  16pt glyph, 13pt semibold ink. */
function Fact({ icon, iconColor, label }: { icon: IconName; iconColor?: string; label: string }) {
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={16} strokeWidth={2} color={iconColor ?? colors.muted} />
      <Text role="chip" numberOfLines={1} style={styles.factLabel}>{label}</Text>
    </View>
  );
}

/** body is a key of the place screen's catalog (MESITA-5833); the titles
 *  are tile names and stay English. */
const OFF_COPY: Record<"reserve" | "offers", { title: string; body: "offReserve" | "offOffers" }> = {
  reserve: { title: "Reserve", body: "offReserve" },
  offers: { title: "Offers", body: "offOffers" },
};

/** The web's drawn "Off" sheet (OffTileSheet.tsx), never the OS alert
 *  (MESITA-5111). */
function OffSheet({ kind, onClose }: { kind: "reserve" | "offers" | null; onClose: () => void }) {
  const pt = usePlaceT();
  const copy = kind ? OFF_COPY[kind] : null;
  return (
    <Modal visible={kind !== null} transparent animationType="fade" onRequestClose={onClose}>
      {/* THE SCRIM BEHIND THE CARD (MESITA-5994): a tap outside closes; a
          tap on the card is the card's, never Close. */}
      <View style={styles.sheetScrim}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheetCard}>
          <Text role="heading">{copy?.title}</Text>
          <Text role="small" tone="muted">{copy ? pt(copy.body) : null}</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.sheetClose}>
            <Text role="strong" tone="onInk">Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function Black({ label, icon, liked = false, whatsapp = false, onPress }: { label: string; icon: "heart" | "map" | "phone" | "share-2" | "rocket"; liked?: boolean; whatsapp?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={icon === "heart" ? { selected: liked } : undefined} onPress={onPress} style={({ pressed }) => [styles.black, pressed && pressedStyle]}>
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

const TEN_MIN = 600_000;

/** The row's 1s tick and the clock in ten-minute steps; null until the
 *  first tick, as the web's server render. */
function useRowTick(): { tick: number; tenMin: number | null } {
  const [state, setState] = useState<{ tick: number; tenMin: number | null }>({ tick: 0, tenMin: null });
  useEffect(() => {
    const step = () => setState((s) => ({ tick: s.tick + 1, tenMin: Math.floor(Date.now() / TEN_MIN) }));
    const first = setTimeout(step, 0);
    const id = setInterval(step, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(id);
    };
  }, []);
  return state;
}

/** One half of the row (MESITA-5163): the glyph over the word at the left,
 *  the value's box at the right, its small lead over the value. The value is
 *  one line and shrinks to fit. */
function Third({
  icon,
  word,
  label,
  onPress,
  chip,
  tone,
  lead,
  value,
}: {
  icon: IconName;
  word: string;
  label: string;
  onPress: () => void;
  chip: StyleProp<ViewStyle>;
  tone: "onInk" | "onInkSoft" | "ink" | "onPay" | "onPrepay";
  lead?: string;
  value: string;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.third, pressed && pressedStyle]}>
      <View style={styles.halfLead}>
        <Icon strokeWidth={2.25} name={icon} size={18} color={colors.onInk} />
        <Text role="button" tone="onInk" numberOfLines={1}>{word}</Text>
      </View>
      <View style={[styles.chip, styles.halfChip, chip]}>
        {lead ? <Text role="meta" tone={tone} numberOfLines={1} style={styles.lead}>{lead}</Text> : null}
        <Text role="rowValue" tone={tone} numberOfLines={1} adjustsFontSizeToFit style={styles.value}>
          {value}
        </Text>
      </View>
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
  top: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm, height: 56, backgroundColor: colors.paper, borderBottomWidth: 1, borderColor: colors.border },
  // Left-aligned, next to the chevron (PlaceDetailTitle.tsx; MESITA-5111).
  topName: { flex: 1, textAlign: "left", marginLeft: space.xs },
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
  faded: { opacity: 0.5 },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  fact: { flexDirection: "row", alignItems: "center", gap: 6, height: 30, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: 10, maxWidth: "100%" },
  factLabel: { flexShrink: 1 },
  // Enriching is solid green (MESITA-2812).
  running: { backgroundColor: colors.good, borderColor: colors.good },
  actions: { flexDirection: "row", gap: space.sm },
  // The web's 52pt dark-grey tile (ProfileActions.tsx h-13 rounded-lg).
  black: { flex: 1, minWidth: 0, backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, alignItems: "center", justifyContent: "center", gap: 4, paddingHorizontal: 4 },
  split: { flexDirection: "row", gap: space.sm },
  // Reserve and Offers: halves, sideways, 52pt, a 6pt frame and 6pt gap
  // (ROW_TILE p-1.5 gap-1.5), the lead 52pt wide (w-13).
  third: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, padding: 6, gap: 6 },
  halfLead: { width: 52, alignItems: "center", justifyContent: "center", gap: 4 },
  halfChip: { flexDirection: "column", gap: 0 },
  creditsRow: { flex: 1, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, padding: 6, gap: 6 },
  // The value box: rounded-md inside the frame (ROW_CHIP).
  chip: { flex: 1, minWidth: 0, borderRadius: radius.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs },
  reserveChip: { backgroundColor: colors.reserve },
  creditsChip: { backgroundColor: colors.creditBox },
  prepayChip: { backgroundColor: colors.prepay },
  offChip: { backgroundColor: colors.onPhotoFill },
  lead: { flexShrink: 1, textTransform: "uppercase", letterSpacing: 0.5 },
  value: { flexShrink: 0 },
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
