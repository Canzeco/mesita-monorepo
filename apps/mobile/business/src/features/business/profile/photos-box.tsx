import { Image } from "expo-image";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { photoUrl } from "@/generated/shared/photo-url";
import { businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";
import { uploadPlacePhoto, type ProfilePlace } from "./api";
import { readPhotoAnalysis } from "./photo-analysis";
import { pickPhotos, shrinkPhoto } from "./photo-pick";

// Profile's Photos box (web-business sections/PhotosCard.tsx): the gallery a
// guest swipes, cover first. An added photo is stored at once
// (business-place-photo-upload) but reaches the gallery only with the page's
// one Save, so Discard drops it like any other edit. Drag is the web's
// desktop extra; the ← → buttons it also has move a photo here.

const GOOGLE_PHOTO_HOSTS = ["googleusercontent.com", "ggpht.com", "googleapis.com"];

function onHost(url: string, domains: readonly string[]): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

/** Where a photo came from, in words; what nothing proves says so. */
function sourceLabel(place: ProfilePlace, url: string, t: BusinessT): string {
  const source = place.photo_source?.[url];
  if (source === "google") return "Google";
  if (source === "instagram") return "Instagram";
  if (url.includes("/place-images/business/")) return t("profile.label.uploadedHere");
  if (onHost(url, GOOGLE_PHOTO_HOSTS)) return "Google";
  return t("profile.label.unknownSource");
}

export function PhotosBox({
  place,
  photos,
  max,
  staff,
  pending,
  owned,
  resetting,
  onReset,
  onChange,
  t,
}: {
  place: ProfilePlace;
  photos: string[];
  max: number;
  staff: boolean;
  pending: boolean;
  owned: boolean;
  resetting: boolean;
  onReset: () => void;
  onChange: (next: (prev: string[]) => string[]) => void;
  t: BusinessT;
}) {
  const [uploading, setUploading] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const busy = pending || uploading > 0;
  const room = max - photos.length;

  const add = async () => {
    setError(null);
    const assets = await pickPhotos(room);
    const take = assets.slice(0, Math.max(0, room));
    if (assets.length > take.length) setError(t("profile.galleryMax", { max }));
    for (const asset of take) {
      setUploading((n) => n + 1);
      try {
        const shrunk = await shrinkPhoto(asset, t);
        if (!shrunk.ok) {
          setError(shrunk.error);
          continue;
        }
        const url = await uploadPlacePhoto(place.id, shrunk.jpeg);
        onChange((prev) => (prev.length < max && !prev.includes(url) ? [...prev, url] : prev));
      } catch (e) {
        setError(e instanceof Error ? e.message : t("profile.photoFailed"));
      } finally {
        setUploading((n) => n - 1);
      }
    }
  };

  const move = (from: number, dir: -1 | 1) =>
    onChange((prev) => {
      const to = from + dir;
      if (to < 0 || to >= prev.length) return prev;
      const next = [...prev];
      [next[from], next[to]] = [next[to], next[from]];
      return next;
    });
  const makeCover = (from: number) => onChange((prev) => [prev[from], ...prev.filter((_, i) => i !== from)]);
  const remove = (at: number) => onChange((prev) => prev.filter((_, i) => i !== at));

  return (
    <PlainCard
      title="Photos"
      count={`${photos.length} of ${max}`}
      sub={t("profile.photosLine", { max })}
      right={
        <View style={styles.inline}>
          {owned ? (
            <>
              <Text role="caption" tone="muted">
                Enrich keeps it
              </Text>
              <Pressable accessibilityRole="button" hitSlop={8} disabled={busy || resetting} onPress={onReset}>
                <Text role="caption" style={styles.reset}>
                  {resetting ? "Resetting…" : "Reset"}
                </Text>
              </Pressable>
            </>
          ) : null}
          <Pill label={uploading > 0 ? "Uploading…" : "Add photos"} disabled={busy || room <= 0} onPress={() => void add()} />
        </View>
      }
    >
      <FreeRow style={styles.body}>
      <View style={styles.grid}>
        {photos.map((src, i) => (
          <View key={src} style={styles.tile}>
            <Pressable accessibilityRole="imagebutton" accessibilityLabel={`Open photo ${i + 1}`} onPress={() => setOpen(i)} style={styles.fill}>
              <Image source={{ uri: photoUrl(src, "card") }} style={styles.fill} contentFit="cover" transition={120} />
            </Pressable>
            {i === 0 ? (
              <View style={[styles.pill, styles.topLeft]}>
                <Text role="tag" tone="onPhoto">
                  Cover
                </Text>
              </View>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel={`Make photo ${i + 1} the cover`} disabled={busy} onPress={() => makeCover(i)} style={[styles.pill, styles.topLeft, busy && styles.off]}>
                <Text role="tag" tone="onPhoto">
                  Make cover
                </Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove photo ${i + 1}`} disabled={busy} hitSlop={4} onPress={() => remove(i)} style={[styles.round, styles.topRight, busy && styles.off]}>
              <Icon name="x" size={14} color={colors.onPhoto} />
            </Pressable>
            {photos.length > 1 ? (
              <View style={styles.bottom}>
                <Pressable accessibilityRole="button" accessibilityLabel={`Move photo ${i + 1} earlier`} disabled={busy || i === 0} onPress={() => move(i, -1)} style={[styles.round, (busy || i === 0) && styles.off]}>
                  <Icon name="arrow-left" size={14} color={colors.onPhoto} />
                </Pressable>
                <View style={styles.pill}>
                  <Text role="tag" tone="onPhoto" style={styles.num}>
                    {i + 1}
                  </Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel={`Move photo ${i + 1} later`} disabled={busy || i === photos.length - 1} onPress={() => move(i, 1)} style={[styles.round, (busy || i === photos.length - 1) && styles.off]}>
                  <Icon name="arrow-right" size={14} color={colors.onPhoto} />
                </Pressable>
              </View>
            ) : (
              <View style={styles.bottom}>
                <View />
                <View style={styles.pill}>
                  <Text role="tag" tone="onPhoto">
                    1
                  </Text>
                </View>
                <View />
              </View>
            )}
          </View>
        ))}
        {room > 0 || uploading > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={uploading > 0 ? "Uploading…" : "Add photos"}
            disabled={busy || room <= 0}
            onPress={() => void add()}
            style={({ pressed }) => [styles.tile, styles.add, pressed && pressedStyle, (busy || room <= 0) && styles.off]}
          >
            {uploading > 0 ? <Spinner /> : <Icon name="image-plus" size={20} color={colors.muted} />}
            <Text role="small" tone="muted" style={styles.bold}>
              {uploading > 0 ? "Uploading…" : "Add photos"}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {photos.length === 0 && uploading === 0 ? (
        <Text role="small" tone="muted">
          {t("profile.photosNone")}
        </Text>
      ) : null}
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      </FreeRow>
      <PhotoViewer
        place={place}
        photos={photos}
        index={open}
        staff={staff}
        busy={busy}
        onIndex={setOpen}
        onMakeCover={(i) => {
          makeCover(i);
          setOpen(0);
        }}
        onRemove={(i) => {
          remove(i);
          setOpen(photos.length <= 1 ? null : Math.min(i, photos.length - 2));
        }}
        t={t}
      />
    </PlainCard>
  );
}

/** The big view (web PhotoDialog, MESITA-7570): the photo large on dark,
 *  swiped or stepped with the arrows, every photo in a row under it, then a
 *  white panel: Photo N of M · Cover, where it came from, what it shows in
 *  one sentence, the rest of Enrich's description as a short table (Shows,
 *  Quality of 5, Light, Shape, how early Enrich puts it), and Make cover and
 *  Remove, kept at the page's Save. Staff read how Enrich picks in two
 *  lines; the prompts themselves live in Admin's Configurations. */
function PhotoViewer({
  place,
  photos,
  index,
  staff,
  busy,
  onIndex,
  onMakeCover,
  onRemove,
  t,
}: {
  place: ProfilePlace;
  photos: string[];
  index: number | null;
  staff: boolean;
  busy: boolean;
  onIndex: (i: number | null) => void;
  onMakeCover: (i: number) => void;
  onRemove: (i: number) => void;
  t: BusinessT;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  const open = index !== null && photos[index] !== undefined;
  const at = open ? index : 0;
  const count = photos.length;
  const url = open ? photos[at] : null;
  // A tap on a thumbnail or an arrow moves the pager; a swipe moves the index.
  useEffect(() => {
    if (open) pager.current?.scrollTo({ x: at * width, animated: false });
  }, [open, at, width]);
  const a = url ? readPhotoAnalysis(place.photo_analysis?.[url]) : null;
  const tag = (v: string) => t(`profile.tag.${v}`, { defaultValue: v.charAt(0).toUpperCase() + v.slice(1) });
  const facts: { label: string; value: ReactNode }[] = [];
  if (a?.kind) facts.push({ label: t("profile.label.factShows"), value: <Text role="label">{tag(a.kind)}</Text> });
  if (a?.quality) {
    const q = a.quality;
    facts.push({
      label: t("profile.label.factQuality"),
      value: (
        <View style={styles.inline}>
          <View style={styles.dots}>
            {[1, 2, 3, 4, 5].map((k) => (
              <View key={k} style={[styles.dot, { backgroundColor: k <= q ? colors.ink : colors.border }]} />
            ))}
          </View>
          <Text role="label" style={styles.num}>
            {t("profile.qualityOf", { n: q })}
          </Text>
        </View>
      ),
    });
  }
  if (a?.light) facts.push({ label: t("profile.label.factLight"), value: <Text role="label">{tag(a.light)}</Text> });
  if (a?.shape) facts.push({ label: t("profile.label.factShape"), value: <Text role="label">{tag(a.shape)}</Text> });
  if (a?.verdict)
    facts.push({
      label: t("profile.label.factEnrich"),
      value: (
        <Text role="label" tone={a.verdict === "white" ? "good" : a.verdict === "black" ? "danger" : "ink"}>
          {t(`profile.verdict.${a.verdict}`)}
        </Text>
      ),
    });
  const go = (to: number) => {
    if (to >= 0 && to < count) onIndex(to);
  };

  return (
    <Sheet open={open} onClose={() => onIndex(null)} flush>
      <View style={styles.viewer}>
        <View style={styles.viewerHead}>
          <Text role="small" tone="onPhoto" style={styles.num}>
            {at + 1} / {count}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t("common.label.close")} hitSlop={10} onPress={() => onIndex(null)}>
            <Icon name="x" size={24} color={colors.onPhoto} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }} style={styles.paper}>
          <View style={styles.dark}>
            <View>
              <ScrollView
                ref={pager}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => go(Math.round(e.nativeEvent.contentOffset.x / width))}
              >
                {photos.map((src, i) => (
                  <View key={src} style={[styles.slide, { width, height: width }]}>
                    <Image accessibilityLabel={i === at && a?.shows ? a.shows : t("profile.label.photo", { number: i + 1 })} source={{ uri: photoUrl(src, "full") }} style={styles.big} contentFit="contain" />
                  </View>
                ))}
              </ScrollView>
              <Pressable accessibilityRole="button" accessibilityLabel={t("profile.label.previousPhoto")} disabled={at === 0} onPress={() => go(at - 1)} style={[styles.arrow, styles.arrowLeft, at === 0 && styles.faint]}>
                <Icon name="arrow-left" size={20} color={colors.onPhoto} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t("profile.label.nextPhoto")} disabled={at === count - 1} onPress={() => go(at + 1)} style={[styles.arrow, styles.arrowRight, at === count - 1 && styles.faint]}>
                <Icon name="arrow-right" size={20} color={colors.onPhoto} />
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel={t("profile.label.everyPhoto")} contentContainerStyle={styles.thumbs}>
              {photos.map((src, k) => (
                <Pressable
                  key={src}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={t("profile.label.photoOf", { number: k + 1, total: count })}
                  accessibilityState={{ selected: k === at }}
                  onPress={() => go(k)}
                  style={[styles.thumb, k === at ? styles.thumbOn : styles.faint]}
                >
                  <Image source={{ uri: photoUrl(src, "card") }} style={styles.fill} contentFit="cover" />
                </Pressable>
              ))}
            </ScrollView>
          </View>
          <View style={styles.aside} accessibilityLabel={t("profile.label.aboutThisPhoto")}>
            <View style={styles.section}>
              <View style={styles.inline}>
                <Text role="title">{t("profile.label.photoOf", { number: at + 1, total: count })}</Text>
                {at === 0 ? (
                  <View style={styles.coverTag}>
                    <Text role="tag" tone="onInk">
                      {t("profile.label.cover")}
                    </Text>
                  </View>
                ) : null}
              </View>
              {url ? (
                <Text role="small" tone="muted">
                  {t("profile.fromSource", { source: sourceLabel(place, url, t) })}
                </Text>
              ) : null}
            </View>
            {a?.shows ? <Text role="body">{a.shows}</Text> : <Text role="small" tone="muted">{t("profile.photoNoDescription")}</Text>}
            {a?.why ? (
              <Text role="small" tone="muted">
                {a.why}
              </Text>
            ) : null}
            {facts.length > 0 ? (
              <View style={styles.facts}>
                {facts.map((f) => (
                  <View key={f.label} style={styles.fact}>
                    <Text role="small" tone="muted">
                      {f.label}
                    </Text>
                    {f.value}
                  </View>
                ))}
              </View>
            ) : null}
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                disabled={busy || at === 0}
                onPress={() => onMakeCover(at)}
                style={({ pressed }) => [styles.action, styles.actionInk, pressed && pressedStyle, (busy || at === 0) && styles.off]}
              >
                <Text role="label" tone="onInk">
                  {t("profile.label.makeCover")}
                </Text>
              </Pressable>
              <Pressable accessibilityRole="button" disabled={busy} onPress={() => onRemove(at)} style={({ pressed }) => [styles.action, styles.actionLine, pressed && pressedStyle, busy && styles.off]}>
                <Text role="label">{t("profile.label.remove")}</Text>
              </Pressable>
            </View>
            <Text role="caption" tone="muted">
              {t("profile.photoOrderNote")}
            </Text>
            {staff ? (
              <View style={[styles.section, styles.how]}>
                <Text role="label">{t("profile.label.howEnrichPicks")}</Text>
                <Text role="small">1. {t("profile.howAnalysis")}</Text>
                <Text role="small">2. {t("profile.howSorting")}</Text>
                <Text role="small" tone="muted">
                  {t("profile.howWhere")}
                  {place.photo_prompts && !place.photo_prompts.vision ? ` ${t("profile.label.visionIsOff")}` : ""}
                </Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: "row", alignItems: "center", gap: space.sm },
  reset: { color: colors.wine, fontWeight: "600" },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "600" },
  body: { gap: space.md },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  tile: { width: "47%", flexGrow: 1, maxWidth: "48.5%", aspectRatio: 1, borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.fill, borderWidth: 1, borderColor: colors.border },
  fill: { width: "100%", height: "100%" },
  add: { alignItems: "center", justifyContent: "center", gap: space.xs, borderStyle: "dashed", backgroundColor: colors.paper },
  pill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.counterScrim },
  round: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: colors.counterScrim },
  topLeft: { position: "absolute", top: 6, left: 6 },
  topRight: { position: "absolute", top: 6, right: 6 },
  bottom: { position: "absolute", left: 6, right: 6, bottom: 6, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  off: { opacity: disabledOpacity },
  viewer: { flex: 1, backgroundColor: colors.ink },
  viewerHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", height: 52, paddingHorizontal: space.lg },
  paper: { flex: 1, backgroundColor: colors.paper },
  dark: { backgroundColor: colors.ink, paddingBottom: space.md },
  slide: { alignItems: "center", justifyContent: "center", paddingHorizontal: space.md },
  big: { width: "100%", height: "100%", borderRadius: radius.xl },
  arrow: { position: "absolute", top: "50%", marginTop: -22, width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: colors.counterScrim },
  arrowLeft: { left: space.md },
  arrowRight: { right: space.md },
  faint: { opacity: disabledOpacity },
  thumbs: { gap: 10, paddingHorizontal: space.lg, paddingTop: space.md },
  thumb: { width: 56, height: 56, borderRadius: radius.lg, overflow: "hidden" },
  thumbOn: { borderWidth: 2, borderColor: colors.onPhoto },
  aside: { padding: space.lg, gap: space.md, backgroundColor: colors.paper },
  section: { gap: space.xs },
  coverTag: { paddingHorizontal: 10, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.ink },
  dots: { flexDirection: "row", gap: 4 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  facts: { borderTopWidth: 1, borderTopColor: colors.hairline },
  fact: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 52, borderBottomWidth: 1, borderBottomColor: colors.hairline },
  actions: { flexDirection: "row", gap: 10, marginTop: space.sm },
  action: { flex: 1, height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  actionInk: { backgroundColor: colors.ink },
  actionLine: { borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
  how: { borderTopWidth: 1, borderTopColor: colors.hairline, paddingTop: space.md, marginTop: space.sm },
});
