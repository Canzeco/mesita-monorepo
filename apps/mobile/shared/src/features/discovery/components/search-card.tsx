import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, radius, shadow, space, text, tracking, weight } from "@/theme";

import type { CatalogPlace } from "../model";
import { CARD_BUTTON, CARD_HEIGHT, CARD_PAD, CARD_PHOTO, PlaceCard } from "./place-card";
import { useT } from "@/lib/i18n/useT";

type Props = {
  place: CatalogPlace;
  width: number;
  onOpen: () => void;
  onReserve: () => void;
  /** Prepay's tap: the place's buy page (MESITA-5171, MESITA-7659). */
  onPrepay?: () => void;
  saved: boolean;
  onSave: () => void;
  onShare: () => void;
};

/** One card on Search's rail: THE HOME CARD, ON THE MAP (Pato, 2026-11-29,
 *  MESITA-5171), a touch smaller (MESITA-8274). EVERY MAP CARD IS ONE
 *  HEIGHT (Pato, 2026-12-08, MESITA-6319), so none shrinks the rail. */
export function SearchCard({ place, width, onOpen, onReserve, onPrepay, saved, onSave, onShare }: Props) {
  return (
    <View style={[styles.frame, styles.fill, { width }]}>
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
        // An ad slot's open counts (the web's SearchRailCard).
        ad={place.isAd === true}
      />
    </View>
  );
}

/** The card while the map loads: the map card's shape and height, so the
 *  empty area's Add card takes it (MESITA-5292). */
export function SearchCardSkeleton({ width }: { width: number }) {
  return (
    <View style={[styles.frame, styles.skeleton, { width }]} accessibilityElementsHidden>
      <View style={styles.skeletonRow}>
        <Skeleton style={styles.skeletonPhoto} />
        <View style={styles.skeletonWords}>
          <Skeleton style={{ height: 16, width: "75%" }} />
          <Skeleton style={{ height: 14, width: "50%" }} />
          <Skeleton style={{ height: 14, width: "60%" }} />
        </View>
      </View>
      <View style={styles.skeletonButtons}>
        <Skeleton style={styles.skeletonRound} />
        <Skeleton style={styles.skeletonRound} />
        <Skeleton style={styles.skeletonButton} />
        <Skeleton style={styles.skeletonButton} />
      </View>
    </View>
  );
}

/** The rail's first page, and the empty area's only card (the web's AddPlaceButton).
 *  ALWAYS A PLACE CARD'S SIZE (Pato, MESITA-5292: "the add new place must always be
 *  same size, even when no places"): beside place cards it takes their height
 *  (MESITA-5177); alone in an empty area it lies over a hidden SearchCardSkeleton
 *  (`EmptyAddCard`). It had its own 13 to 6 there and stood taller. */
export function AddCard({
  width,
  empty,
  filterLabel,
  onAdd,
  compact = false,
}: {
  /** Omitted: the box it lies in (Home's banner, MESITA-6956). */
  width?: number;
  empty: boolean;
  filterLabel: string | null;
  onAdd: () => void;
  /** Home's half-height banner (MESITA-6959): the headline beside Add a
   *  place on one row, no second line. Search never sets it. */
  compact?: boolean;
}) {
  const t = useT();
  const line =
    empty && filterLabel
      ? t("search.add.nothingFor", { family: filterLabel })
      : empty
        ? t("search.add.nothing")
        : t("search.add.notYet");
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("home.addPlace.cta")}
      onPress={onAdd}
      style={[styles.add, styles.addFill, compact && styles.addCompact, width === undefined ? null : { width }]}
      testID="search-add"
    >
      {({ pressed }) =>
        compact ? (
          <>
            {/* Home's compact line asks the question (MESITA-6964, Pato: "Not on Mesita yet?"). */}
            <Text style={[styles.addHead, styles.addHeadCompact]} numberOfLines={2}>
              {t("home.addPlace.notYet")}
            </Text>
            <View style={[styles.addCta, styles.addCtaCompact, pressed && styles.ctaPressed]}>
              <Icon strokeWidth={2} name="zap" size={16} color={colors.onInk} fill />
              <Text role="label" tone="onInk">{t("home.addPlace.cta")}</Text>
            </View>
          </>
        ) : (
        <>
          <Text style={styles.addHead}>{t("search.add.headline")}</Text>
          <Text style={styles.addLine}>{line}</Text>
          <View style={[styles.addCta, pressed && styles.ctaPressed]}>
            <Icon strokeWidth={2} name="zap" size={16} color={colors.onInk} fill />
            {/* Guests Add, admin keeps Create (MESITA-6890, MESITA-6956). */}
            <Text role="label" tone="onInk">{t("home.addPlace.cta")}</Text>
          </View>
        </>
        )
      }
    </Pressable>
  );
}

/** The empty area's Add card: a hidden card skeleton sizes it, so it is the
 *  rail's Add card to the point (MESITA-5292). */
export function EmptyAddCard(props: Parameters<typeof AddCard>[0] & { width: number }) {
  return (
    <View>
      <View style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <SearchCardSkeleton width={props.width} />
      </View>
      <View style={StyleSheet.absoluteFill}>
        <AddCard {...props} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  frame: { minHeight: CARD_HEIGHT.map, borderRadius: radius["2xl"], boxShadow: shadow.elev },
  // Every card on the rail one height: the page stretches to the tallest (MESITA-5177).
  fill: { flex: 1 },
  // No border on the map's cards (Pato, MESITA-7387): the shadow lifts them.
  skeleton: { overflow: "hidden", backgroundColor: colors.paper },
  skeletonRow: { height: CARD_PHOTO.map, flexDirection: "row" },
  skeletonPhoto: { flex: 1, height: "100%", borderRadius: 0 },
  skeletonWords: { flex: 1, justifyContent: "center", gap: space.sm, padding: space.md },
  skeletonButtons: { flexDirection: "row", gap: space.sm, padding: CARD_PAD, borderTopWidth: 1, borderColor: colors.hairline },
  skeletonRound: { width: CARD_BUTTON, height: CARD_BUTTON, borderRadius: radius.full },
  skeletonButton: { flex: 1, height: CARD_BUTTON, borderRadius: radius.full },
  // The Add card: a place card's height, always (MESITA-5292).
  add: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 20,
    borderRadius: radius["2xl"],
    // White glass with dark words (MESITA-6967), the button black (Pato, MESITA-7115).
    backgroundColor: colors.addGlass,
    boxShadow: shadow.elev,
  },
  // Fills the card's height, 12 above and below.
  addFill: { flex: 1, paddingVertical: 12 },
  addHead: { ...text.base, lineHeight: text.sm.lineHeight, fontWeight: weight.semibold, letterSpacing: text.base.fontSize * tracking.tight, color: colors.ink, textAlign: "center" },
  // Home's banner is flat: no shadow on Home (Pato, MESITA-6970: "shadows
  // look bad in home"). Search's card keeps one over the map.
  addCompact: { borderWidth: 1, borderColor: colors.border, boxShadow: [], flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8, paddingLeft: 20, paddingRight: 12 },
  addHeadCompact: { flexShrink: 1, textAlign: "left" },
  addCtaCompact: { marginTop: 0 },
  addLine: { ...text.sm, color: colors.muted, textAlign: "center" },
  addCta: {
    marginTop: 8,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: 20,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
  },
  ctaPressed: { transform: [{ scale: 0.96 }] },
});
