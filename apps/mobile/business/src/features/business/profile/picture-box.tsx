import { Image } from "expo-image";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { photoUrl } from "@/generated/shared/photo-url";
import { businessColors as colors, disabledOpacity, radius, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";
import { uploadPlacePhoto } from "./api";
import { pickPhotos, shrinkPhoto } from "./photo-pick";

// Profile's Profile picture box (web-business sections/ProfilePictureCard.tsx):
// the round photo guests see beside the name. Until the place picks one it
// follows the cover; a pick (a gallery photo or an upload) saves with the
// page's one Save and sticks. The photo is the button: it opens the picker,
// whose first circle is the cover (null, follow it again).

export function PictureBox({
  placeId,
  gallery,
  pick,
  pending,
  onPick,
  t,
}: {
  placeId: string;
  gallery: string[];
  pick: string | null;
  pending: boolean;
  onPick: (url: string | null) => void;
  t: BusinessT;
}) {
  const [choosing, setChoosing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cover = gallery[0] ?? null;
  const shown = pick ?? cover;
  const busy = pending || uploading;

  const upload = async () => {
    setError(null);
    const [asset] = await pickPhotos(1);
    if (!asset) return;
    setUploading(true);
    try {
      const shrunk = await shrinkPhoto(asset, t);
      if (!shrunk.ok) return setError(shrunk.error);
      onPick(await uploadPlacePhoto(placeId, shrunk.jpeg));
      setChoosing(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("profile.photoFailed"));
    } finally {
      setUploading(false);
    }
  };

  return (
    <PlainCard title="Profile picture" sub={t("profile.pictureSubtitle")}>
      <FreeRow style={styles.body}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Change the profile picture"
          accessibilityState={{ expanded: choosing, disabled: busy }}
          disabled={busy}
          onPress={() => setChoosing((c) => !c)}
          style={[styles.face, busy && styles.off]}
        >
          {shown ? <Image source={{ uri: photoUrl(shown, "thumb") }} style={styles.fill} contentFit="cover" /> : <Icon name="image-plus" size={20} color={colors.muted} />}
        </Pressable>
        <View style={styles.words}>
          <Text role="label">{pick ? "Your pick" : shown ? "Your cover photo" : "No photo yet"}</Text>
          <Text role="caption" tone="muted">
            {pick ? t("profile.pictureKeeps") : t("profile.pictureFollows")}
          </Text>
        </View>
        <Pill label={choosing ? "Close" : "Change"} hint={choosing ? "Close the photo picker" : "Change the profile picture"} disabled={busy} onPress={() => setChoosing((c) => !c)} />
      </View>
      {choosing ? (
        <View style={styles.grid}>
          {gallery.map((src, i) => {
            const selected = (pick ?? cover) === src;
            return (
              <Pressable
                key={src}
                accessibilityRole="button"
                accessibilityLabel={i === 0 ? "Use the cover" : `Use photo ${i + 1}`}
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => onPick(i === 0 ? null : src)}
                style={[styles.circle, selected && styles.selected, busy && styles.off]}
              >
                <Image source={{ uri: photoUrl(src, "thumb") }} style={styles.fill} contentFit="cover" />
                {selected ? (
                  <View style={styles.check}>
                    <Icon name="check" size={20} color={colors.onPhoto} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
          <Pressable accessibilityRole="button" accessibilityLabel="Upload a photo" disabled={busy} onPress={() => void upload()} style={[styles.circle, styles.add, busy && styles.off]}>
            {uploading ? <Spinner /> : <Icon name="image-plus" size={20} color={colors.muted} />}
          </Pressable>
        </View>
      ) : null}
      {error ? (
        <Text role="small" tone="danger" accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      </FreeRow>
    </PlainCard>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md },
  body: { gap: space.lg },
  face: { width: 80, height: 80, borderRadius: 40, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.fill, borderWidth: 1, borderColor: colors.border },
  fill: { width: "100%", height: "100%" },
  words: { flex: 1, minWidth: 0, gap: 2 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  circle: { width: "23%", aspectRatio: 1, borderRadius: radius.full, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: colors.fill, borderWidth: 1, borderColor: colors.border },
  selected: { borderWidth: 2, borderColor: colors.ink },
  check: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: colors.dim },
  add: { borderStyle: "dashed", backgroundColor: colors.paper },
  off: { opacity: disabledOpacity },
});
