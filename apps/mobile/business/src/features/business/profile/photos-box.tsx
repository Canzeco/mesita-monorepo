import { Image } from "expo-image";
import { useState } from "react";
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
export function sourceLabel(place: ProfilePlace, url: string): string {
  const source = place.photo_source?.[url];
  if (source === "google") return "Google";
  if (source === "instagram") return "Instagram";
  if (url.includes("/place-images/business/")) return "Uploaded here";
  if (onHost(url, GOOGLE_PHOTO_HOSTS)) return "Google";
  return "Unknown source";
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
      <PhotoViewer place={place} photos={photos} index={open} staff={staff} onIndex={setOpen} t={t} />
    </PlainCard>
  );
}

/** The big view (web PhotoDialog): the photo, swiped left and right, its
 *  place in the gallery, where it came from, what Enrich saw; staff also
 *  read the Images step's two prompts. */
function PhotoViewer({
  place,
  photos,
  index,
  staff,
  onIndex,
  t,
}: {
  place: ProfilePlace;
  photos: string[];
  index: number | null;
  staff: boolean;
  onIndex: (i: number | null) => void;
  t: BusinessT;
}) {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const open = index !== null && photos[index] !== undefined;
  const url = open ? photos[index] : null;
  const description = url ? (place.photo_analysis?.[url]?.trim() ?? "") : "";
  const prompts = place.photo_prompts;
  return (
    <Sheet open={open} onClose={() => onIndex(null)} flush>
      <View style={styles.viewer}>
        <View style={styles.viewerHead}>
          <View style={styles.words}>
            <Text role="strong">
              Photo {(index ?? 0) + 1} of {photos.length}
              {index === 0 ? " · Cover" : ""}
            </Text>
            {url ? (
              <Text role="small" tone="muted">
                {sourceLabel(place, url)}
              </Text>
            ) : null}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" hitSlop={10} onPress={() => onIndex(null)}>
            <Icon name="x" size={22} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + space.xl }}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            contentOffset={{ x: (index ?? 0) * width, y: 0 }}
            onMomentumScrollEnd={(e) => onIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
            style={styles.black}
          >
            {photos.map((src, i) => (
              <Image key={src} accessibilityLabel={`Photo ${i + 1}`} source={{ uri: photoUrl(src, "full") }} style={{ width, height: width }} contentFit="contain" />
            ))}
          </ScrollView>
          <View style={styles.aside}>
            <View style={styles.section}>
              <Text role="caption" tone="muted" style={styles.eyebrow}>
                What Enrich saw
              </Text>
              <Text role="small">{description || t("profile.photoNoDescription")}</Text>
            </View>
            {staff && prompts ? (
              <>
                <View style={styles.section}>
                  <Text role="caption" tone="muted" style={styles.eyebrow}>
                    Analysis prompt (describes each photo)
                  </Text>
                  <Text role="caption" style={styles.prompt}>
                    {prompts.analysis}
                  </Text>
                </View>
                <View style={styles.section}>
                  <Text role="caption" tone="muted" style={styles.eyebrow}>
                    Sorting prompt (reads every description, returns one order)
                  </Text>
                  <Text role="caption" style={styles.prompt}>
                    {prompts.sorting}
                  </Text>
                </View>
                <Text role="caption" tone="muted">
                  Today&apos;s prompts from Configurations › Enriching › Images{prompts.vision ? "" : " (Vision is off)"}. A description was written by the prompt live when that Enrich ran.
                </Text>
              </>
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
  viewer: { flex: 1, backgroundColor: colors.paper },
  viewerHead: { flexDirection: "row", alignItems: "flex-start", gap: space.md, padding: space.lg },
  words: { flex: 1, minWidth: 0 },
  black: { backgroundColor: colors.ink },
  aside: { padding: space.lg, gap: space.lg },
  section: { gap: space.xs },
  eyebrow: { textTransform: "uppercase", letterSpacing: 0.6 },
  prompt: { padding: space.md, borderRadius: radius.lg, backgroundColor: colors.fillSoft },
});
