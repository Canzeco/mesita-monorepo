import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, radius, shadow, text, tracking, weight } from "@/theme";

import type { CatalogPlace } from "../model";
import { PlaceCard } from "./place-card";

/** The web's card buttons: 32 tall. */
const BUTTON = 32;
const STEP = 8;

type Props = {
  place: CatalogPlace;
  width: number;
  selected: boolean;
  saved: boolean;
  onOpen: () => void;
  onReserve: () => void;
  /** Prepay's tap: the place's Offers page (MESITA-5171). */
  onPrepay?: () => void;
  onSave: () => void;
  onShare: () => void;
};

/** One card on Search's rail: THE HOME CARD, ON THE MAP (Pato, 2026-11-29,
 *  MESITA-5171, his sketch and pick E): the web's RailCard. Photo 5 to info 8
 *  (MESITA-5175), Premier along the photo's bottom; name, facts, Reserve | Prepay, Save | Share.
 *  It was a black Premier · Reserve · Prepay band over a 134 pt card
 *  (MESITA-5094 to MESITA-5145) with the credit chip on the photo. */
export function SearchCard({ place, width, selected, saved, onOpen, onReserve, onPrepay, onSave, onShare }: Props) {
  return (
    <View style={[styles.frame, { width }]}>
      <PlaceCard
        map
        place={place}
        saved={saved}
        onOpen={onOpen}
        onReserve={onReserve}
        onPrepay={onPrepay}
        onSave={onSave}
        onShare={onShare}
        onGenerate={place.googleOnly === true ? onOpen : undefined}
      />
      {selected ? <View pointerEvents="none" style={styles.ring} /> : null}
    </View>
  );
}

/** The card while the map loads: the Home card's shape (the web's RailCardSkeleton). */
export function SearchCardSkeleton({ width }: { width: number }) {
  return (
    <View style={[styles.frame, styles.skeleton, { width }]} accessibilityElementsHidden>
      <Skeleton style={styles.skeletonPhoto} />
      <View style={styles.skeletonInfo}>
        <Skeleton style={{ height: 16, width: "75%" }} />
        <Skeleton style={{ height: 14, width: "50%" }} />
        <Skeleton style={{ height: 14, width: "60%" }} />
        <View style={styles.skeletonButtons}>
          <Skeleton style={styles.skeletonButton} />
          <Skeleton style={styles.skeletonButton} />
        </View>
        <View style={[styles.skeletonButtons, styles.skeletonSecond]}>
          <Skeleton style={styles.skeletonButton} />
          <Skeleton style={styles.skeletonButton} />
        </View>
      </View>
    </View>
  );
}

/** The rail's first page, and the empty area's only card (the web's AddPlaceButton). */
export function AddCard({ width, empty, filterLabel, onAdd }: { width: number; empty: boolean; filterLabel: string | null; onAdd: () => void }) {
  const line =
    empty && filterLabel
      ? `Nothing here for ${filterLabel} yet. Takes under 10 seconds.`
      : empty
        ? "Nothing here yet. Takes under 10 seconds."
        : "Not on Mesita yet? Takes under 10 seconds.";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Add a place" onPress={onAdd} style={[styles.add, { width }]} testID="search-add">
      {({ pressed }) => (
        <>
          <Text style={styles.addHead}>Add a new place to Mesita</Text>
          <Text style={styles.addLine}>{line}</Text>
          <View style={[styles.addCta, pressed && styles.ctaPressed]}>
            <Icon strokeWidth={2} name="zap" size={16} color={colors.ink} fill />
            <Text role="label">Add a place</Text>
          </View>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius["2xl"], boxShadow: shadow.elev },
  // The pin the rail is on: a 2 pt ink ring over the card.
  ring: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderWidth: 2, borderColor: colors.inkRing, borderRadius: radius["2xl"] },
  skeleton: { flexDirection: "row", overflow: "hidden", backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  skeletonPhoto: { flex: 5, borderRadius: 0 },
  skeletonInfo: { flex: 8, gap: STEP, padding: STEP },
  skeletonSecond: { marginTop: 0 },
  skeletonButtons: { marginTop: "auto", flexDirection: "row", gap: STEP },
  skeletonButton: { flex: 1, height: BUTTON },
  // The Add card: about a card's height, 13 wide to 6 tall (MESITA-5175).
  add: {
    aspectRatio: 13 / 6,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 20,
    borderRadius: radius["2xl"],
    backgroundColor: colors.ink,
    boxShadow: shadow.elev,
  },
  addHead: { ...text.base, lineHeight: text.sm.lineHeight, fontWeight: weight.semibold, letterSpacing: text.base.fontSize * tracking.tight, color: colors.paper, textAlign: "center" },
  addLine: { ...text.sm, color: colors.onInkSoft, textAlign: "center" },
  addCta: {
    marginTop: 8,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    borderRadius: radius.full,
    backgroundColor: colors.paper,
  },
  ctaPressed: { transform: [{ scale: 0.96 }] },
});
