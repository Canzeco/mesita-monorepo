import { Image } from "expo-image";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { RemoveSaved } from "@/components/remove-saved";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, pressedStyle, radius, space, weight } from "@/theme";
import { formatPlacePriceChip } from "@/generated/shared/lib/place-price";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { formatCompactCount, formatDistanceKm, formatRating } from "@/generated/shared/lib/format";
import { toAmPm } from "@/generated/shared/lib/place-time";
import { DEFAULT_CURRENCY, moneyLabel } from "@/generated/shared/lib/money";
import { rowOfferSlides } from "@/generated/shared/lib/offers";
import { reserveTimes } from "@/generated/shared/lib/reserve-times";

import { getPlaceDetail } from "../api";
import { MenuTab } from "./menu-panel";
import { Overview } from "./overview";
import { Reviews } from "./reviews";
import { Social } from "./social";

type Nav = {
  onMenu: () => void;
  onOpenMenu: (index: number) => void;
  onContact: () => void;
  onReport: () => void;
  onReserve: () => void;
  onOffers: () => void;
  /** The Credits box: the guest's Loyalty Card at this place. */
  onCredits: () => void;
  onBack: () => void;
  saved: boolean;
  onSave: () => void;
};

const TABS = ["Overview", "Reviews", "Social", "Menu"] as const;
type Tab = (typeof TABS)[number];

export function PlaceScreen({ id, center = null, ...nav }: Nav & { id: string; center?: { lat: number; lng: number } | null }) {
  const query = useQuery({ queryKey: ["place-detail", id], queryFn: ({ signal }) => getPlaceDetail(id, signal) });
  const copy = useErrorCopy(query.error);
  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;
  if (!query.data) {
    return (
      <View style={styles.gone}>
        <Text role="heading">This place is gone</Text>
      </View>
    );
  }
  return <PlaceView place={query.data} center={center} {...nav} />;
}

export function PlaceView({ place, center = null, onMenu, onOpenMenu, onContact, onReport, onReserve, onOffers, onCredits, onBack, saved, onSave }: Nav & { place: PlaceDetail; center?: { lat: number; lng: number } | null }) {
  const width = useWindowDimensions().width;
  const [tab, setTab] = useState<Tab>("Overview");
  const [photo, setPhoto] = useState(0);
  const [drop, setDrop] = useState(false);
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
  const share = () => void Share.share({ message: `${place.name}\nhttps://mesita.ai/place/${place.id}` });
  const maps = () => {
    if (place.lat == null || place.lng == null) return;
    void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`);
  };

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page} testID="place">
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.iconBtn}>
          <Icon strokeWidth={2.25} name="arrow-left" size={22} />
        </Pressable>
        <Text role="strong" numberOfLines={1} style={styles.topName}>{place.name}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="More" onPress={onReport} style={styles.iconBtn}>
          <Text role="strong">···</Text>
        </Pressable>
      </View>
      <View style={styles.identity}>
        {place.profilePhoto ? (
          <Image source={place.profilePhoto} style={styles.avatar} contentFit="cover" />
        ) : (
          <View style={styles.avatar} />
        )}
        <Stat mark="G" value={place.google.rating != null ? formatRating(place.google.rating) ?? "-" : "-"} detail={place.google.count != null ? formatCompactCount(place.google.count, true) : undefined} />
        <Stat mark="IG" value={place.instagram.followers != null ? formatCompactCount(place.instagram.followers) : "-"} />
        <Stat mark="f" value={place.facebook.followers != null ? formatCompactCount(place.facebook.followers) : "-"} />
      </View>
      <View style={styles.facts}>
        {place.category ? <Fact label={place.category} /> : null}
        {price ? <Fact label={price} /> : null}
        {place.google.rating != null ? <Fact label={`${formatRating(place.google.rating)} (${place.google.count ?? 0})`} /> : null}
        {open !== null ? <Fact label={`${open ? "Open" : "Closed"}${when ? ` until ${toAmPm(when)}` : ""}`} tone={open ? "price" : "closed"} /> : null}
        {place.zone ? <Fact label={place.zone} /> : null}
        {distance != null ? <Fact label={formatDistanceKm(distance)} /> : null}
      </View>
      <View style={styles.actions}>
        <Black label={saved ? "Saved" : "Save"} icon={saved ? "heart-filled" : "heart"} onPress={() => (saved ? setDrop(true) : onSave())} />
        <Black label="Maps" icon="map-pin" onPress={maps} />
        <Black label="Contact" icon="phone" onPress={onContact} />
        <Black label="Share" icon="share-2" onPress={share} />
        <Black label="Upgrade" icon="rocket" onPress={() => void Linking.openURL(`https://mesita.ai/place/${place.id}/upgrade`)} />
      </View>
      {/* THREE ROWS (Pato, 2026-11-28, MESITA-5157: "save maps contact share
          upgrade / credits long (only if has credits) / reserve offers"): the
          web's rows (ProfileActions.tsx). Credits is one long row, drawn only
          with credit here; Reserve and Offers are halves; every tile is dark
          grey, not black. EVERY ROW THE SAME HEIGHT, THE HALVES SIDEWAYS
          (MESITA-5163: "all buttons must be same height … reserve word at the
          left … offers word left, and actual offers right"): the glyph over
          the word at the left, the value box at the right, 64 like the tiles.
          Offers' box: "PREPAY $200MX" small over "+20% Bonus", turning
          through every voucher (MESITA-5168: "mention the amounts"). */}
      {creditCents > 0 ? (
        <View style={styles.split}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Credits here: ${credits}. Opens your Loyalty Card.`}
            onPress={onCredits}
            style={({ pressed }) => [styles.creditsRow, pressed && pressedStyle]}
          >
            {/* The glyph over the word, as Reserve and Offers (MESITA-5247, the web's). */}
            <View style={styles.halfLead}>
              <Icon strokeWidth={2.25} name="wallet" size={18} color={colors.onInk} />
              <Text role="caption" tone="onInk" numberOfLines={1}>Credits</Text>
            </View>
            <View style={[styles.chip, styles.creditsChip]}>
              <Text role="button" tone="ink" numberOfLines={1} adjustsFontSizeToFit style={styles.value}>{credits}</Text>
            </View>
          </Pressable>
        </View>
      ) : null}
      <View style={styles.split}>
        <Third
          icon="calendar-check"
          word="Reserve"
          label={reserveOn ? `Reserve a table${time ? `, from ${time.day} ${time.time}` : ""}` : "Reserve, off: this place doesn't offer reservations"}
          onPress={() => (reserveOn ? onReserve() : Alert.alert("Reserve", "This place doesn't offer reservations."))}
          chip={reserveOn ? styles.reserveChip : styles.offChip}
          tone={reserveOn ? "onInk" : "onInkSoft"}
          lead={time?.day}
          value={reserveOn ? (time?.time ?? "") : "Off"}
        />
        <Third
          icon="tag"
          word="Offers"
          label={offersOn ? `Offers${offer ? `: ${offer.boxWords ?? offer.spoken}` : ""}` : "Offers, off: this place has no offers"}
          onPress={() => (offersOn ? onOffers() : Alert.alert("Offers", "This place has no offers right now."))}
          chip={offer ? styles.prepayChip : styles.offChip}
          tone={offer ? "onPrepay" : "onInkSoft"}
          lead={offer?.lead || undefined}
          value={offer ? offer.pillShort : offersOn ? "" : "Off"}
        />
      </View>
      <RemoveSaved
        name={drop ? place.name : null}
        onCancel={() => setDrop(false)}
        onConfirm={() => {
          setDrop(false);
          onSave();
        }}
      />
      <View style={styles.tabs}>
        {TABS.map((name) => (
          <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: tab === name }} onPress={() => setTab(name)} style={styles.tab}>
            <Text role="label" tone={tab === name ? "ink" : "muted"}>{name}</Text>
            {tab === name ? <View style={styles.tabLine} /> : null}
          </Pressable>
        ))}
      </View>
      {tab === "Overview" ? <Overview place={place} width={width} photo={photo} onPhoto={setPhoto} /> : null}
      {tab === "Reviews" ? <Reviews place={place} /> : null}
      {tab === "Social" ? <Social placeId={place.id} /> : null}
      {tab === "Menu" ? <MenuTab place={place} onMenu={onMenu} onOpen={onOpenMenu} /> : null}
    </ScrollView>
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

function Stat({ mark, value, detail }: { mark: string; value: string; detail?: string }) {
  return (
    <View style={styles.stat}>
      <Text role="strong">{mark}</Text>
      <Text role="small">{detail ? `${value} ${detail}` : value}</Text>
    </View>
  );
}

function Fact({ label, tone = "ink" }: { label: string; tone?: "ink" | "price" | "closed" }) {
  return (
    <View style={styles.fact}>
      <Text role="caption" tone={tone}>{label}</Text>
    </View>
  );
}

function Black({ label, icon, onPress }: { label: string; icon: "heart" | "heart-filled" | "map-pin" | "phone" | "share-2" | "rocket" | "calendar"; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.black, pressed && pressedStyle]}>
      <Icon strokeWidth={2.25} name={icon} size={18} color={colors.onInk} />
      <Text role="caption" tone="onInk">{label}</Text>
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
  wraps = false,
}: {
  icon: "calendar-check" | "tag";
  word: string;
  label: string;
  onPress: () => void;
  chip: StyleProp<ViewStyle>;
  tone: "onInk" | "onInkSoft" | "ink" | "onPay" | "onPrepay";
  lead?: string;
  value: string;
  wraps?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.third, pressed && pressedStyle]}>
      <View style={styles.halfLead}>
        <Icon strokeWidth={2.25} name={icon} size={18} color={colors.onInk} />
        <Text role="caption" tone="onInk" numberOfLines={1}>{word}</Text>
      </View>
      <View style={[styles.chip, styles.halfChip, chip]}>
        {lead ? <Text role="meta" tone={tone} numberOfLines={1} style={styles.lead}>{lead}</Text> : null}
        <Text
          role="button"
          tone={tone}
          numberOfLines={wraps ? 2 : 1}
          adjustsFontSizeToFit={!wraps}
          style={[styles.value, wraps && styles.wraps]}
        >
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
  fill: { flex: 1, backgroundColor: colors.paper },
  gone: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xl },
  page: { paddingBottom: space.xl, gap: space.md },
  top: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.sm, minHeight: 48 },
  topName: { flex: 1, textAlign: "center" },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  identity: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.fill },
  stat: { flex: 1, alignItems: "center" },
  facts: { flexDirection: "row", flexWrap: "wrap", gap: space.sm, paddingHorizontal: space.lg },
  fact: { borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingHorizontal: space.md, paddingVertical: space.xs },
  actions: { flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg },
  black: { flex: 1, backgroundColor: colors.tile, borderRadius: radius["2xl"], minHeight: 64, alignItems: "center", justifyContent: "center", gap: 4 },
  split: { flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg },
  // Reserve and Offers: halves, sideways, the tiles' 64 (MESITA-5163).
  third: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius["2xl"], minHeight: 64, padding: 8, gap: space.xs },
  halfLead: { width: 56, alignItems: "center", justifyContent: "center", gap: 4 },
  halfChip: { flexDirection: "column", gap: 0 },
  creditsRow: { flex: 1, flexDirection: "row", alignItems: "stretch", backgroundColor: colors.tile, borderRadius: radius["2xl"], minHeight: 64, padding: 8, gap: space.sm },
  chip: { flex: 1, minHeight: 24, borderRadius: radius.md, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs },
  reserveChip: { backgroundColor: colors.reserve },
  // Grey, not white (MESITA-5247, the web's bg-muted).
  creditsChip: { backgroundColor: colors.creditBox },
  prepayChip: { backgroundColor: colors.prepay },
  offChip: { backgroundColor: colors.onPhotoFill },
  lead: { flexShrink: 1, textTransform: "uppercase" },
  value: { flexShrink: 0, fontWeight: weight.bold, fontVariant: ["tabular-nums"] },
  wraps: { flexShrink: 1, textAlign: "center" },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.border },
  tab: { flex: 1, alignItems: "center", paddingVertical: space.md },
  tabLine: { position: "absolute", left: space.md, right: space.md, bottom: 0, height: 2, backgroundColor: colors.distance },
  hero: { height: 240, backgroundColor: colors.fill },
  count: { position: "absolute", right: space.md, top: space.md, backgroundColor: colors.scrim, borderRadius: 999, paddingHorizontal: space.sm, paddingVertical: 2 },
  block: { paddingHorizontal: space.lg, gap: space.xs },
  row: { paddingVertical: space.md, borderBottomWidth: 1, borderColor: colors.border },
});
