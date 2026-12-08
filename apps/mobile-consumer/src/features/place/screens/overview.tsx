import { Image } from "expo-image";
import { useT } from "@/lib/i18n/useT";
import type { ReactNode } from "react";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import MapView, { Marker, PROVIDER_GOOGLE } from "react-native-maps";

import { familyPicture } from "@/components/family-pictures";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { formatDistanceKm } from "@/generated/shared/lib/format";
import { toAmPm } from "@/generated/shared/lib/place-time";
import { colors, radius, searchMapStyle, space } from "@/theme";
import { usePlaceLink } from "./place-link";

/** A boxed section, titled, white on the grey page (box.tsx; MESITA-5111). */
function Box({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.cardBox}>
      <View style={styles.cardHead}>
        <Text role="strong">{title}</Text>
        {right}
      </View>
      {children}
    </View>
  );
}

/** Overview under the facts: photos, about, location, hours, popular
 *  times, links, families, tags, stats, score — each its own white card
 *  (PlaceDetailBody.tsx; MESITA-5111). */
export function Overview({ place, width, photo, onPhoto }: { place: PlaceDetail; width: number; photo: number; onPhoto: (index: number) => void }) {
  const t = useT();
  const photos = place.photos.length ? place.photos : place.profilePhoto ? [place.profilePhoto] : [];
  return (
    <View style={styles.box}>
      <Box title="Photos">
        {photos.length ? (
          <View>
            <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} onMomentumScrollEnd={(e) => {
              const w = e.nativeEvent.layoutMeasurement.width || 1;
              onPhoto(Math.round(e.nativeEvent.contentOffset.x / w));
            }}>
              {photos.map((uri) => <Image key={uri} source={uri} style={[styles.hero, { width: width - space.lg * 4, height: width - space.lg * 4 }]} contentFit="cover" />)}
            </ScrollView>
            {photos.length > 1 ? (
              <View style={styles.count}>
                <Text role="caption" tone="onInk">{`${photo + 1} / ${photos.length}`}</Text>
              </View>
            ) : null}
            {photos.length > 1 ? (
              <View style={styles.dots}>
                {photos.map((uri, index) => (
                  <View key={uri} style={[styles.dot, index === photo && styles.dotOn]} />
                ))}
              </View>
            ) : null}
          </View>
        ) : <Text role="body" tone="muted">{t("place.photos.none")}</Text>}
      </Box>
      <Presentation text={place.long_description} />
      <Location place={place} />
      {place.hours_table.length ? <Hours place={place} /> : null}
      <PopularTimes place={place} />
      <Links place={place} />
      <Tags place={place} />
      <Stats place={place} />
      <Score place={place} />
    </View>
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
  const [open, setOpen] = useState(false);
  const body = presentationText(text);
  if (!body) return null;
  const folded = body.length > FOLD_OVER && !open;
  return (
    <Box title="Presentation">
      <View style={styles.hours}>
        <Text role="body">{folded ? `${body.slice(0, FOLD_OVER).trim()}…` : body}</Text>
        {folded ? (
          <Pressable accessibilityRole="button" onPress={() => setOpen(true)}>
            <Text role="label">Show more</Text>
          </Pressable>
        ) : null}
      </View>
    </Box>
  );
}

function uberUrl(place: PlaceDetail): string {
  const drop: Record<string, string | number> = {
    addressLine1: place.name.trim() || "Destination",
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

function Location({ place }: { place: PlaceDetail }) {
  const openLink = usePlaceLink();
  const t = useT();
  if (!place.address && place.lat == null) return null;
  const maps = place.reviews_maps.google_maps_url ?? (place.address ? `https://maps.google.com/?q=${encodeURIComponent(place.address)}` : "");
  const distance = place.distance_km > 0 ? formatDistanceKm(place.distance_km) : null;
  const hasCoords = typeof place.lat === "number" && typeof place.lng === "number";
  return (
    <Box title="Location" right={distance ? <Text role="caption" tone="muted">{distance}</Text> : undefined}>
      {place.address ? <Text role="body">{place.address}</Text> : null}
      {hasCoords ? (
        // The web's embedded map (location-hours.tsx h-36/144px); tap opens
        // Google Maps, as the web's iframe does (MESITA-5111).
        <Pressable accessibilityRole="link" accessibilityLabel={t("place.mapsLabel", { place: place.name })} onPress={() => (maps ? openLink(maps) : null)} style={styles.mapBox}>
          <MapView
            provider={PROVIDER_GOOGLE}
            style={styles.map}
            customMapStyle={searchMapStyle}
            scrollEnabled={false}
            zoomEnabled={false}
            rotateEnabled={false}
            pitchEnabled={false}
            pointerEvents="none"
            initialCamera={{ center: { latitude: place.lat as number, longitude: place.lng as number }, zoom: 15, heading: 0, pitch: 0 }}
          >
            <Marker coordinate={{ latitude: place.lat as number, longitude: place.lng as number }} />
          </MapView>
        </Pressable>
      ) : null}
      <View style={styles.hour}>
        {maps ? (
          <Pressable accessibilityRole="link" accessibilityLabel={t("place.mapsLabel", { place: place.name })} onPress={() => openLink(maps)} style={styles.mapBtn}>
            <Text role="label">Google Maps</Text>
          </Pressable>
        ) : null}
        <Pressable accessibilityRole="link" onPress={() => openLink(uberUrl(place))} style={styles.mapBtn}>
          <Text role="label">Ask Uber</Text>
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

function Hours({ place }: { place: PlaceDetail }) {
  const t = useT();
  const today = place.timezone ? weekdayThere(place.timezone) : "";
  const until = place.open_now ? place.closes_at : place.opens_at;
  // In the guest's language (MESITA-5954): "Abierto hasta las 11:00 PM".
  const open = place.open_now;
  const now =
    open === true || open === false
      ? until
        ? t(open ? "place.hours.openUntil" : "place.hours.closedUntil", { time: toAmPm(until) })
        : t(open ? "place.hours.open" : "place.hours.closed")
      : null;
  return (
    <Box title="Hours">
      <View style={styles.hours}>
        {now ? (
          <View style={styles.hour}>
            <Text role="small" tone="muted">Now</Text>
            <Text role="small" tone={place.open_now ? "price" : "closed"}>{now}</Text>
          </View>
        ) : null}
        {place.hours_table.map((row) => {
          const on = row.day === today;
          return (
            <View key={row.day} style={styles.hour}>
              <Text role="small" tone={on ? "ink" : "muted"}>{row.day}</Text>
              <Text role="small" tone={row.range.toLowerCase() === "closed" ? "muted" : "ink"}>{row.range}</Text>
            </View>
          );
        })}
      </View>
    </Box>
  );
}

function PopularTimes({ place }: { place: PlaceDetail }) {
  const t = useT();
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
    <Box title="Popular times" right={<Text role="caption" tone="muted">{t("place.popular.fromGoogle")}</Text>}>
      <View style={styles.sorts}>
        {days.map((day) => {
          const on = day.day === featured.day;
          return (
            <Pressable key={day.day} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setSelected(day.day)} style={[styles.dayChip, on && styles.dayChipOn]}>
              <Text role="caption" tone={on ? "onInk" : "muted"}>{day.day.slice(0, 3)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text role="caption" tone="muted">{t("place.popular.busiest", { range: featured.range })}</Text>
      {bars.length > 0 ? (
        <View style={styles.bars}>
          {bars.map((value, index) => (
            <View key={index} style={[styles.bar, { height: Math.max(Math.min(value, 1), 0.06) * 72 }]} />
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
  const stats = place.profile_stats;
  if (!stats) return null;
  const cells = [
    { key: "viewed", label: "Mesita Views", n: stats.viewed },
    { key: "saved", label: "Mesita Likes", n: stats.saved },
  ];
  return (
    <Box title="Stats">
      <View style={styles.hour}>
        {cells.map((cell) => (
          <View key={cell.key} style={styles.stat}>
            <Text role="caption" tone="muted">{cell.label}</Text>
            <Text role="title">{cell.n.toLocaleString("en-US")}</Text>
          </View>
        ))}
      </View>
    </Box>
  );
}

function Score({ place }: { place: PlaceDetail }) {
  const score = place.score;
  if (!score) return null;
  const rows: { key: string; label: string; value: string; strong?: boolean }[] = [
    { key: "proximity", label: "Proximity", value: scoreNumber(score.proximity) },
    { key: "popularity", label: "Google", value: scoreNumber(score.popularity) },
    { key: "premier", label: "Premier", value: `×${scoreNumber(score.premier, 0)}` },
    ...(score.timing !== undefined
      ? [
          { key: "timing", label: "Timing", value: `×${scoreNumber(score.timing)}` },
        ]
      : []),
    { key: "final", label: "Final", value: scoreNumber(score.final), strong: true },
  ];
  return (
    <Box title="Score">
      {rows.map((row) => (
        <View key={row.key} style={styles.hour}>
          <Text role="small" tone={row.strong ? "ink" : "muted"}>{row.label}</Text>
          <Text role="small">{row.value}</Text>
        </View>
      ))}
    </Box>
  );
}

function Tags({ place }: { place: PlaceDetail }) {
  const familyLabels = new Set(place.families.map((row) => row.label.trim().toLowerCase()));
  const tags = place.tags.filter((tag) => !familyLabels.has(tag.label.trim().toLowerCase()));
  if (place.families.length === 0 && tags.length === 0) return null;
  return (
    <Box title="Tags">
      <View style={styles.tags}>
        {/* A family wears its bundled picture, the chips' own, never the
            emoji as text: iOS drew one of those as "?" (MESITA-6322). */}
        {place.families.map((row) => {
          const picture = familyPicture(row.key);
          return (
            <View key={row.key} style={[styles.tag, styles.familyTag]}>
              {picture ? <Image source={picture} style={styles.familyPicture} contentFit="contain" accessible={false} /> : null}
              <Text role="caption">{row.label}</Text>
            </View>
          );
        })}
        {tags.map((tag) => (
          <View key={tag.slug} style={styles.tag}>
            <Text role="caption">{tag.label}</Text>
          </View>
        ))}
      </View>
    </Box>
  );
}

/** The web's "Links" card (tags-links-meta.tsx's LinksBox): phone,
 *  website, social and booking channels, each a chip with a coloured
 *  icon (MESITA-5111). Never names the network in copy — the icon alone
 *  carries it. */
function Links({ place }: { place: PlaceDetail }) {
  const openLink = usePlaceLink();
  const channels: { key: string; icon: IconName; label: string; color?: string; url: string }[] = [];
  if (place.phone) channels.push({ key: "phone", icon: "phone-call", label: "Call", color: colors.price, url: `tel:${place.phone}` });
  if (place.channels.whatsapp_url) channels.push({ key: "whatsapp", icon: "message-circle", label: "WhatsApp", color: colors.price, url: place.channels.whatsapp_url });
  if (place.channels.instagram_url) channels.push({ key: "instagram", icon: "instagram", label: "Instagram", color: colors.instagramMark, url: place.channels.instagram_url });
  if (place.channels.facebook_url) channels.push({ key: "facebook", icon: "facebook", label: "Facebook", color: colors.facebookMark, url: place.channels.facebook_url });
  if (place.channels.website_url) channels.push({ key: "website", icon: "globe", label: "Website", color: colors.distance, url: place.channels.website_url });
  if (place.reservations.opentable_url) channels.push({ key: "opentable", icon: "utensils", label: "OpenTable", color: colors.ink, url: place.reservations.opentable_url });
  if (place.reservations.uber_eats_url) channels.push({ key: "ubereats", icon: "bike", label: "Uber Eats", color: colors.ink, url: place.reservations.uber_eats_url });
  if (place.reviews_maps.google_review_url) channels.push({ key: "review", icon: "star-filled", label: "Leave a review", color: colors.star, url: place.reviews_maps.google_review_url });
  if (channels.length === 0) return null;
  return (
    <Box title="Links">
      <View style={styles.links}>
        {channels.map((channel) => (
          <Pressable key={channel.key} accessibilityRole="link" accessibilityLabel={channel.label} onPress={() => openLink(channel.url)} style={styles.linkChip}>
            <Icon name={channel.icon} size={16} color={channel.color} />
            <Text role="label" numberOfLines={1}>{channel.label}</Text>
          </Pressable>
        ))}
      </View>
    </Box>
  );
}

const styles = StyleSheet.create({
  box: { gap: space.md, paddingBottom: space.md },
  // The web's white, bordered card (box.tsx; MESITA-5111).
  cardBox: { backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, marginHorizontal: space.lg, padding: space.lg, gap: space.sm },
  cardHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  hero: { height: 220, backgroundColor: colors.fill, borderRadius: radius.lg },
  count: { position: "absolute", right: space.md, bottom: space.md, backgroundColor: colors.scrim, borderRadius: radius.lg, paddingHorizontal: space.sm, paddingVertical: space.xs },
  // The carousel's dots (media.tsx/ImageCarousel; MESITA-5111).
  dots: { flexDirection: "row", justifyContent: "center", gap: space.xs, marginTop: space.sm },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.border },
  dotOn: { backgroundColor: colors.ink },
  block: { gap: space.xs },
  hours: { gap: space.xs, padding: space.md, borderRadius: radius.xl, backgroundColor: colors.fill },
  hour: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  mapBtn: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, backgroundColor: colors.fill },
  // The web's embedded map, 144px (location-hours.tsx h-36; MESITA-5111).
  mapBox: { height: 144, borderRadius: radius.lg, overflow: "hidden", borderWidth: 1, borderColor: colors.border },
  map: { flex: 1 },
  sorts: { flexDirection: "row", gap: 4 },
  dayChip: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, backgroundColor: colors.fill },
  dayChipOn: { backgroundColor: colors.ink },
  stat: { flex: 1, gap: 4, padding: space.md, borderRadius: radius.xl, backgroundColor: colors.fill },
  bars: { height: 72, flexDirection: "row", alignItems: "flex-end", gap: 4 },
  bar: { flex: 1, borderRadius: 99, backgroundColor: colors.ink },
  tags: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tag: { backgroundColor: colors.fill, borderRadius: radius.lg, paddingHorizontal: space.sm, paddingVertical: space.xs },
  familyTag: { flexDirection: "row", alignItems: "center", gap: space.xs },
  familyPicture: { width: 14, height: 14 },
  // The web's 2-column channel grid (tags-links-meta.tsx's ChannelChips; MESITA-5111).
  links: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  linkChip: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 44, minWidth: "47%", flexGrow: 1, borderRadius: radius.xl, backgroundColor: colors.fill, paddingHorizontal: space.md },
});
