import { Image } from "expo-image";
import { useT } from "@/lib/i18n/useT";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import type { ComponentRef, ReactNode } from "react";
import { useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";

import { FacebookLogo, GoogleG, InstagramLogo, OpenTableMark, UberBadge, UberEatsMark, WhatsAppChannelMark } from "@/components/channel-marks";
import { familyPicture } from "@/components/family-pictures";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { capabilityOn } from "@/generated/shared/capabilities";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { formatDistanceKm } from "@/generated/shared/lib/format";
import { toAmPm } from "@/generated/shared/lib/place-time";
import { buttonHeight, colors, radius, searchMapStyle, shadow, space, weight } from "@/theme";
import { usePlaceLink } from "./place-link";
import i18n from "@/lib/i18n/config";

/** A boxed section, titled, white on the grey page (box.tsx; MESITA-5111). */
function Box({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.cardBox}>
      <View style={styles.cardHead}>
        <Text role="cardTitle">{title}</Text>
        {typeof right === "string" ? <Text role="caption" tone="muted" style={styles.cardRight}>{right}</Text> : right}
      </View>
      {children}
    </View>
  );
}

/** Overview under the facts: photos, about, location, hours, popular
 *  times, links, families, tags, stats, score — each its own white card
 *  (PlaceDetailBody.tsx; MESITA-5111). */
export function Overview({ place, distance = null, photo, onPhoto }: { place: PlaceDetail; distance?: number | null; photo: number; onPhoto: (index: number) => void }) {
  return (
    <>
      {/* No photos, no Photos box (media.tsx). */}
      {place.photos.length ? <Photos photos={place.photos} photo={photo} onPhoto={onPhoto} /> : null}
      <Presentation text={place.long_description} />
      <Location place={place} distance={distance} />
      {place.hours_table.length ? <Hours place={place} /> : null}
      <PopularTimes place={place} />
      <Links place={place} />
      <Tags place={place} />
      <Stats place={place} />
      <Score place={place} />
    </>
  );
}

/** The web's ImageCarousel in the Photos box: square, rounded-lg, the
 *  pill dots on the photo's top, "n / m" at its top right (1 / 1 too,
 *  MESITA-3532), a tap on a side third pages. */
function Photos({ photos, photo, onPhoto }: { photos: string[]; photo: number; onPhoto: (index: number) => void }) {
  const pt = usePlaceT();
  const [side, setSide] = useState(0);
  const track = useRef<ComponentRef<typeof ScrollView>>(null);
  const page = (direction: -1 | 1) => {
    const next = (((photo + direction) % photos.length) + photos.length) % photos.length;
    track.current?.scrollTo({ x: next * side, animated: true });
    onPhoto(next);
  };
  return (
    <Box title={pt("wordPhotos")}>
      <View style={[styles.carousel, side ? { height: side } : null]} onLayout={(e) => setSide(e.nativeEvent.layout.width)}>
        {side ? (
          <ScrollView
            ref={track}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => onPhoto(Math.round(e.nativeEvent.contentOffset.x / (side || 1)))}
          >
            {photos.map((uri, index) => <Image key={`${uri}-${index}`} source={uri} style={{ width: side, height: side }} contentFit="cover" />)}
          </ScrollView>
        ) : null}
        {photos.length > 1 ? (
          <>
            <Pressable accessibilityRole="button" accessibilityLabel={pt("wordPreviousPhoto")} onPress={() => page(-1)} style={[styles.zone, styles.zoneLeft]} />
            <Pressable accessibilityRole="button" accessibilityLabel={pt("wordNextPhoto")} onPress={() => page(1)} style={[styles.zone, styles.zoneRight]} />
            <View pointerEvents="none" style={styles.dots}>
              {photos.map((uri, index) => <View key={`${uri}-${index}`} style={[styles.dot, index === photo && styles.dotOn]} />)}
            </View>
          </>
        ) : null}
        <View pointerEvents="none" style={styles.count}>
          <Text role="counter" tone="onInk">{`${Math.min(photo, photos.length - 1) + 1} / ${photos.length}`}</Text>
        </View>
      </View>
    </Box>
  );
}

const FOLD_OVER = 400;

function presentationText(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  const blankSplit = normalized.split(/\n\s*\n+/).map((part) => part.replace(/\n+/g, " ").replace(/[ \t]+/g, " ").trim()).filter(Boolean);
  if (blankSplit.length > 1) return blankSplit.join("\n\n");
  const soft = normalized.split(/\n+/).map((part) => part.replace(/[ \t]+/g, " ").trim()).filter(Boolean);
  return soft.length > 1 ? soft.join("\n\n") : normalized;
}

function Presentation({ text }: { text: string }) {
  const t = useT();
  const pt = usePlaceT();
  const [open, setOpen] = useState(false);
  const body = presentationText(text);
  if (!body) return null;
  const folded = body.length > FOLD_OVER && !open;
  return (
    <Box title={t("place.label.presentation")}>
      {/* The text in its own grey panel (AboutBox.tsx, MESITA-3435). */}
      <View style={[styles.panel, styles.aboutPanel, !folded && styles.aboutOpen]}>
        <Text role="prose" numberOfLines={folded ? 6 : undefined}>{body}</Text>
        {folded ? (
          <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.inlineButton}>
            <Text role="label">{pt("wordShowMore")}</Text>
          </Pressable>
        ) : null}
      </View>
    </Box>
  );
}

function uberUrl(place: PlaceDetail): string {
  const drop: Record<string, string | number> = {
    addressLine1: place.name.trim() || i18n.t("place.label.destination"),
    addressLine2: place.address.trim(),
  };
  if (typeof place.lat === "number" && Number.isFinite(place.lat) && typeof place.lng === "number" && Number.isFinite(place.lng)) {
    drop.latitude = place.lat;
    drop.longitude = place.lng;
  }
  const params = new URLSearchParams();
  params.set("drop[0]", JSON.stringify(drop));
  return `https://m.uber.com/looking?${params.toString()}`;
}

/** `distance`: the screen's own (the server's, else from the guest's
 *  point); none, no line (MESITA-6373). */
function Location({ place, distance }: { place: PlaceDetail; distance: number | null }) {
  const openLink = usePlaceLink();
  const pt = usePlaceT();
  const hasCoords = typeof place.lat === "number" && Number.isFinite(place.lat) && typeof place.lng === "number" && Number.isFinite(place.lng);
  if (!place.address && !hasCoords && !place.reviews_maps.google_maps_url) return null;
  const maps = place.reviews_maps.google_maps_url ?? `https://maps.google.com/?q=${encodeURIComponent(place.address)}`;
  return (
    <Box title={pt("wordLocation")} right={distance != null ? formatDistanceKm(distance) : undefined}>
      {/* The map first, 144pt, a tap through to Google Maps; the address
          under it; then Google Maps and Ask Uber side by side, each with
          its own mark (location-hours.tsx, MESITA-2688). */}
      {hasCoords ? (
        <Pressable accessibilityRole="link" accessibilityLabel={pt("wordOpenInMaps", { place: place.name })} onPress={() => openLink(maps)} style={styles.mapBox}>
          {/* THE TOUCHES ARE OFF HERE, NEVER ON THE MAP ITSELF (MESITA-7136): iOS
              reuses a closed map view for the next map, and react-native-maps
              hands it over with its touches still off, so Search's map would
              not move after a place was opened. */}
          <View pointerEvents="none" style={styles.map}>
            <MapView
              provider={PROVIDER_GOOGLE}
              style={styles.map}
              customMapStyle={searchMapStyle}
              scrollEnabled={false}
              zoomEnabled={false}
              rotateEnabled={false}
              pitchEnabled={false}
              initialCamera={{ center: { latitude: place.lat as number, longitude: place.lng as number }, zoom: 16, heading: 0, pitch: 0 }}
            >
              <Marker coordinate={{ latitude: place.lat as number, longitude: place.lng as number }} />
            </MapView>
          </View>
        </Pressable>
      ) : null}
      {place.address ? <Text role="prose">{place.address}</Text> : null}
      <View style={styles.pair}>
        <Pressable accessibilityRole="link" accessibilityLabel={pt("wordOpenInMaps", { place: place.name })} onPress={() => openLink(maps)} style={({ pressed }) => [styles.placeButton, pressed && styles.pressed]}>
          <GoogleG size={16} />
          <Text role="label" numberOfLines={1}>Google Maps</Text>
        </Pressable>
        <Pressable accessibilityRole="link" onPress={() => openLink(uberUrl(place))} style={({ pressed }) => [styles.placeButton, pressed && styles.pressed]}>
          <UberBadge height={16} />
          <Text role="label" numberOfLines={1}>{pt("wordAskUber")}</Text>
        </Pressable>
      </View>
    </Box>
  );
}

function weekdayThere(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "long" }).format(new Date());
  } catch {
    return new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(new Date());
  }
}

/** "13:00–22:00" → "1 PM–10 PM", the rows on the Now row's clock. */
const rangeAmPm = (range: string) => range.replace(/\d{1,2}:\d{2}/g, (time) => toAmPm(time));

function Hours({ place }: { place: PlaceDetail }) {
  const today = place.timezone ? weekdayThere(place.timezone) : "";
  const until = place.open_now ? place.closes_at : place.opens_at;
  // In the guest's language (MESITA-5954): "Abierto hasta las 11:00 PM",
  // from the catalog the web's place screen reads too (MESITA-6456).
  const pt = usePlaceT();
  const open = place.open_now;
  const now =
    open === true || open === false
      ? until
        ? pt(open ? "stateOpenUntil" : "stateClosedUntil", { time: toAmPm(until) })
        : pt(open ? "stateOpen" : "stateClosed")
      : null;
  const rows = [
    ...(now ? [{ key: "now", day: pt("wordNow"), range: now, now: true }] : []),
    ...place.hours_table.map((row) => ({ key: row.day, day: row.day, range: row.range, now: false })),
  ];
  return (
    <Box title={pt("wordHours")}>
      {/* The week in the grey panel, a hairline between rows, Now first
          with a clock, green open, red closed (location-hours.tsx). */}
      <View style={[styles.panel, styles.listPanel]}>
        {rows.map((row, index) => {
          const on = row.day === today;
          const closed = row.range.toLowerCase() === "closed";
          return (
            <View key={row.key} style={[styles.listRow, index > 0 && styles.listRule, index === 0 && styles.listFirst, index === rows.length - 1 && styles.listLast]}>
              {row.now ? (
                <View style={styles.nowLabel}>
                  <Icon name="clock" size={16} strokeWidth={2} color={colors.muted} />
                  <Text role="small" tone="muted">{pt("wordNow")}</Text>
                </View>
              ) : (
                <Text role={on ? "label" : "small"} tone={on ? "ink" : "muted"}>{row.day}</Text>
              )}
              {row.now ? (
                <Text role="label" numberOfLines={1} style={[styles.listValue, { color: open ? colors.emerald : colors.placeRed }]}>{row.range}</Text>
              ) : (
                <Text role={on && !closed ? "label" : "small"} tone={closed ? "muted" : "ink"} numberOfLines={1} style={styles.listValue}>{rangeAmPm(row.range)}</Text>
              )}
            </View>
          );
        })}
      </View>
    </Box>
  );
}

function PopularTimes({ place }: { place: PlaceDetail }) {
  const t = useT();
  const pt = usePlaceT();
  const days = place.popular_times.filter((day) => day.day && day.range);
  let today = "";
  try {
    today = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: place.timezone || undefined }).format(new Date());
  } catch {
    today = new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(new Date());
  }
  const initial = days.find((day) => day.day.trim().slice(0, 3).toLowerCase() === today.slice(0, 3).toLowerCase())?.day ?? days[0]?.day ?? "";
  const [selected, setSelected] = useState(initial);
  if (days.length === 0) return null;
  const featured = days.find((day) => day.day === selected) ?? days[0];
  const bars = featured.bars.filter((value) => Number.isFinite(value));
  return (
    <Box title={pt("wordPopularTimes")} right={pt("wordFromGoogle")}>
      <View style={styles.sorts}>
        {days.map((day) => {
          const on = day.day === featured.day;
          return (
            <Pressable key={day.day} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setSelected(day.day)} style={[styles.dayChip, on && styles.dayChipOn]}>
              <Text role="button" tone={on ? "page" : "muted"}>{day.day.slice(0, 3)}</Text>
            </Pressable>
          );
        })}
      </View>
      {/* "Busiest" muted, the range in semibold ink (popular-times.tsx). */}
      <Text role="caption" tone="muted">
        {t("place.popular.busiest", { range: "" })}
        <Text role="caption" style={styles.semibold}>{featured.range}</Text>
      </Text>
      {bars.length > 0 ? (
        <View style={styles.bars}>
          {bars.map((value, index) => (
            <View key={index} style={[styles.bar, { height: Math.max(Math.min(value, 1), 0.06) * 96 }]} />
          ))}
        </View>
      ) : null}
    </Box>
  );
}

function scoreNumber(value: number | null | undefined, digits = 2): string {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(digits) : "n/a";
}

function Stats({ place }: { place: PlaceDetail }) {
  const pt = usePlaceT();
  const stats = place.profile_stats;
  if (!stats) return null;
  const cells = [
    { key: "viewed", label: pt("wordMesitaViews"), n: stats.viewed, icon: "eye" as const },
    { key: "saved", label: pt("wordMesitaLikes"), n: stats.saved, icon: "heart" as const },
  ];
  return (
    <Box title={pt("wordStats")}>
      <View style={styles.pair}>
        {cells.map((cell) => (
          <View key={cell.key} style={styles.stat}>
            <View style={styles.statLabel}>
              <Icon name={cell.icon} size={14} strokeWidth={2} color={colors.muted} />
              <Text role="caption" tone="muted">{cell.label}</Text>
            </View>
            <Text role="figure">{cell.n.toLocaleString("en-US")}</Text>
          </View>
        ))}
      </View>
    </Box>
  );
}

function Score({ place }: { place: PlaceDetail }) {
  const pt = usePlaceT();
  const score = place.score;
  if (!score) return null;
  const rows: { key: string; label: string; value: string; strong?: boolean }[] = [
    { key: "proximity", label: pt("wordProximity"), value: scoreNumber(score.proximity) },
    { key: "popularity", label: "Google", value: scoreNumber(score.popularity) },
    // MESITA-7700: no Premier row while Premier is off.
    ...(capabilityOn(place, "premier") ? [{ key: "premier", label: pt("wordPremier"), value: `×${scoreNumber(score.premier, 0)}` }] : []),
    ...(score.timing !== undefined
      ? [
          { key: "timing", label: pt("wordTiming"), value: `×${scoreNumber(score.timing)}` },
        ]
      : []),
    { key: "final", label: pt("wordFinal"), value: scoreNumber(score.final), strong: true },
  ];
  return (
    <Box title={pt("wordScore")}>
      <View>
        {rows.map((row, index) => (
          <View key={row.key} style={[styles.listRow, index > 0 && styles.listRule, index === 0 && styles.listFirst, index === rows.length - 1 && styles.listLast]}>
            <Text role={row.strong ? "label" : "small"} tone={row.strong ? "ink" : "muted"}>{row.label}</Text>
            <Text role={row.strong ? "label" : "small"} style={styles.tabular}>{row.value}</Text>
          </View>
        ))}
      </View>
    </Box>
  );
}

function Tags({ place }: { place: PlaceDetail }) {
  const pt = usePlaceT();
  const familyLabels = new Set(place.families.map((row) => row.label.trim().toLowerCase()));
  const tags = place.tags.filter((tag) => !familyLabels.has(tag.label.trim().toLowerCase()));
  if (place.families.length === 0 && tags.length === 0) return null;
  return (
    <Box title={pt("wordTags")}>
      <View style={styles.tags}>
        {/* A family wears its bundled picture, the chips' own, never the
            emoji as text: iOS drew one of those as "?" (MESITA-6322). */}
        {place.families.map((row) => {
          const picture = familyPicture(row.key);
          return (
            <View key={row.key} style={[styles.tag, styles.familyTag]}>
              {picture ? <Image source={picture} style={styles.familyPicture} contentFit="contain" accessible={false} /> : null}
              <Text role="chip">{row.label}</Text>
            </View>
          );
        })}
        {tags.map((tag) => (
          <View key={tag.slug} style={styles.tag}>
            <Text role="chip">{tag.label}</Text>
          </View>
        ))}
      </View>
    </Box>
  );
}

/** A stored link opens only over https (tags-links-meta.tsx). */
function isHttps(url: string): boolean {
  try {
    return new URL(url).protocol === "https:";
  } catch {
    return false;
  }
}

/** OpenTable and Uber Eats only on a real restaurant page (tags-links-meta.tsx). */
function isBookingPage(key: "opentable" | "ubereats", url: string): boolean {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    if (key === "ubereats") return (host === "ubereats.com" || host.endsWith(".ubereats.com")) && parsed.pathname.includes("/store/");
    return /(^|\.)opentable\.[a-z.]+$/.test(host) && parsed.pathname.startsWith("/r/");
  } catch {
    return false;
  }
}

/** The web's "Links" card (tags-links-meta.tsx's LinksBox): two columns of
 *  the grey 44pt place button, each with its brand's own mark, the out
 *  arrow on every link that leaves the app. Phone · Website · WhatsApp ·
 *  Instagram · Facebook · OpenTable · Uber Eats · Google Maps. */
function Links({ place }: { place: PlaceDetail }) {
  const t = useT();
  const pt = usePlaceT();
  const openLink = usePlaceLink();
  // grid-cols-2 gap-2: each button half the row less the gap, so an odd
  // last one stays half wide (MESITA-6373).
  const [row, setRow] = useState(0);
  const half = row ? (row - space.sm) / 2 : undefined;
  const channels: { key: string; label: string; mark: ReactNode; url: string }[] = [];
  if (place.phone) channels.push({ key: "phone", label: t("app.label.phone"), mark: <Icon name="phone" size={16} strokeWidth={2} color={colors.emerald} />, url: `tel:${place.phone.replace(/\s+/g, "")}` });
  const { website_url, whatsapp_url, instagram_url, facebook_url } = place.channels;
  if (website_url && isHttps(website_url)) channels.push({ key: "website", label: pt("wordWebsite"), mark: <Icon name="globe" size={16} strokeWidth={2} color={colors.website} />, url: website_url });
  if (whatsapp_url && isHttps(whatsapp_url)) channels.push({ key: "whatsapp", label: "WhatsApp", mark: <WhatsAppChannelMark size={16} />, url: whatsapp_url });
  if (instagram_url && isHttps(instagram_url)) channels.push({ key: "instagram", label: "Instagram", mark: <InstagramLogo size={16} />, url: instagram_url });
  if (facebook_url && isHttps(facebook_url)) channels.push({ key: "facebook", label: "Facebook", mark: <FacebookLogo size={16} />, url: facebook_url });
  const { opentable_url, uber_eats_url } = place.reservations;
  if (opentable_url && isHttps(opentable_url) && isBookingPage("opentable", opentable_url)) channels.push({ key: "opentable", label: "OpenTable", mark: <OpenTableMark size={16} />, url: opentable_url });
  if (uber_eats_url && isHttps(uber_eats_url) && isBookingPage("ubereats", uber_eats_url)) channels.push({ key: "ubereats", label: "Uber Eats", mark: <UberEatsMark size={16} />, url: uber_eats_url });
  const mapsUrl = place.reviews_maps.google_maps_url;
  if (mapsUrl && isHttps(mapsUrl)) channels.push({ key: "maps", label: "Google Maps", mark: <GoogleG size={16} />, url: mapsUrl });
  if (channels.length === 0) return null;
  return (
    <Box title={pt("wordLinks")}>
      <View style={styles.links} onLayout={(e) => setRow(e.nativeEvent.layout.width)}>
        {channels.map((channel) => (
          <Pressable key={channel.key} accessibilityRole="link" accessibilityLabel={channel.label} onPress={() => openLink(channel.url)} style={({ pressed }) => [styles.placeButton, styles.linkButton, half ? { width: half } : null, pressed && styles.pressed]}>
            {channel.mark}
            <Text role="label" numberOfLines={1} style={styles.linkLabel}>{channel.label}</Text>
            {channel.url.startsWith("tel:") ? null : (
              <View style={styles.out}>
                <Icon name="square-arrow-out-up-right" size={12} strokeWidth={2} />
              </View>
            )}
          </Pressable>
        ))}
      </View>
    </Box>
  );
}

const styles = StyleSheet.create({
  // The web's card (box.tsx): white, a hairline, rounded-xl, p-4, 12pt
  // between its parts; the tab body gives the 16pt sides.
  cardBox: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, padding: space.lg, gap: space.md },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space.md },
  cardRight: { flexShrink: 1, textAlign: "right" },
  // The carousel: square, rounded-lg.
  carousel: { width: "100%", aspectRatio: 1, borderRadius: radius.lg, overflow: "hidden", backgroundColor: colors.fill },
  zone: { position: "absolute", top: 0, bottom: 0, width: "33%" },
  zoneLeft: { left: 0 },
  zoneRight: { right: 0 },
  // The pill dots on the photo (CarouselPillDots): 6pt, the current 20pt.
  dots: { position: "absolute", top: space.md, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: space.sm },
  dot: { width: 6, height: 6, borderRadius: radius.full, backgroundColor: colors.dotOff, boxShadow: shadow.onPhoto },
  dotOn: { width: 20, backgroundColor: colors.onPhoto },
  // "n / m" (CarouselSlideCounter): top right, black/60, rounded-md.
  count: { position: "absolute", right: space.md, top: space.md, backgroundColor: colors.counterScrim, borderRadius: radius.md, paddingHorizontal: space.sm, paddingVertical: 2, boxShadow: shadow.onPhoto },
  // The grey panel inside a card (AboutBox, Hours): rounded-lg.
  panel: { backgroundColor: colors.fill, borderRadius: radius.lg },
  aboutPanel: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  aboutOpen: { paddingBottom: space.lg },
  inlineButton: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  listPanel: { paddingHorizontal: space.lg, paddingVertical: space.md },
  // A row of a list split by hairlines (HOURS_ROW_CLASS, the Score box).
  listRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md, paddingVertical: space.sm },
  listRule: { borderTopWidth: 1, borderColor: colors.border },
  listFirst: { paddingTop: 0 },
  listLast: { paddingBottom: 0 },
  listValue: { flexShrink: 1, textAlign: "right", fontVariant: ["tabular-nums"] },
  nowLabel: { flexDirection: "row", alignItems: "center", gap: space.sm },
  tabular: { fontVariant: ["tabular-nums"] },
  // The web's embedded map, 144pt (location-hours.tsx h-36).
  mapBox: { height: 144, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: colors.border, backgroundColor: colors.mapLoading },
  semibold: { fontWeight: weight.semibold },
  map: { flex: 1 },
  pair: { flexDirection: "row", gap: space.sm },
  // THE ONE LABELLED BUTTON (PLACE_BUTTON_CLASS): 44pt, rounded-lg, 14pt
  // semibold, a 16pt mark 6pt from the word, on the grey fill.
  placeButton: { flex: 1, minWidth: 0, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.lg, backgroundColor: colors.fill },
  pressed: { transform: [{ scale: 0.99 }] },
  sorts: { flexDirection: "row", gap: space.xs },
  dayChip: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, backgroundColor: colors.fillSoft },
  dayChipOn: { backgroundColor: colors.ink },
  stat: { flex: 1, gap: space.xs, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.fill },
  statLabel: { flexDirection: "row", alignItems: "center", gap: space.sm },
  bars: { height: 96, flexDirection: "row", alignItems: "flex-end", gap: space.xs },
  bar: { flex: 1, borderRadius: radius.full, backgroundColor: colors.popularBar },
  // Tags: outlined chips (PLACE_OUTLINE_CHIP_CLASS), 8pt apart.
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tag: { flexDirection: "row", alignItems: "center", gap: space.sm, height: buttonHeight.small, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: space.sm },
  familyTag: {},
  familyPicture: { width: 16, height: 16 },
  // Two equal columns (ChannelChips' grid-cols-2 gap-2).
  links: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  linkButton: { flex: 0, flexBasis: "auto", width: "48%" },
  linkLabel: { flexShrink: 1 },
  out: { opacity: 0.55 },
});
