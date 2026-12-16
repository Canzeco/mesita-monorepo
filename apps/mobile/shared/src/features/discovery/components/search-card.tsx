import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { colors, leading, radius, shadow, text, tracking, weight } from "@/theme";

import type { CatalogPlace } from "../model";
import { PlaceCard } from "./place-card";
import { useT } from "@/lib/i18n/useT";

/** The web's card buttons: 32 tall. */
const BUTTON = 32;
const STEP = 8;
/** The card name's line: base at leading-snug. */
const NAME_LINE = text.base.fontSize * leading.snug;
/** EVERY MAP CARD ONE HEIGHT (Pato, 2026-12-08, MESITA-6319): a card with
 *  the Reserve | Discounts row — padding, the name and two fact lines, then two
 *  button rows, inside a 1 pt border — whether or not the place has them, so
 *  a place with neither never shrinks the rail. */
export const MAP_CARD_HEIGHT = 1 + STEP + NAME_LINE + 2 + text.sm.lineHeight * 2 + 2 + STEP + BUTTON + STEP + BUTTON + STEP + 1;

type Props = {
  place: CatalogPlace;
  width: number;
  selected: boolean;
  saved: boolean;
  onOpen: () => void;
  onReserve: () => void;
  /** Discounts' tap: the place's Offers page (MESITA-5171). */
  onPrepay?: () => void;
  onSave: () => void;
  onShare: () => void;
};

/** One card on Search's rail: THE HOME CARD, ON THE MAP (Pato, 2026-11-29,
 *  MESITA-5171, his sketch and pick E): the web's RailCard. Photo 5 to info 8
 *  (MESITA-5175), Premier along the photo's bottom; name, facts, Reserve | Discounts, Save | Share.
 *  It was a black Premier · Reserve · Prepay band over a 134 pt card
 *  (MESITA-5094 to MESITA-5145) with the credit chip on the photo. */
export function SearchCard({ place, width, selected, saved, onOpen, onReserve, onPrepay, onSave, onShare }: Props) {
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
        // An ad slot's open counts (the web's SearchRailCard, isAdPlace).
        ad={place.isAd === true}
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
        {/* The bars sit in the real lines' boxes (the name's 22, the facts' 20, 2 apart),
            so the skeleton is a card's height: the empty area's Add card takes it (MESITA-5292). */}
        <View style={styles.skeletonWords}>
          <View style={[styles.skeletonLine, { height: NAME_LINE }]}>
            <Skeleton style={{ height: 16, width: "75%" }} />
          </View>
          <View style={[styles.skeletonLine, { height: text.sm.lineHeight }]}>
            <Skeleton style={{ height: 14, width: "50%" }} />
          </View>
          <View style={[styles.skeletonLine, { height: text.sm.lineHeight }]}>
            <Skeleton style={{ height: 14, width: "60%" }} />
          </View>
        </View>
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
  frame: { minHeight: MAP_CARD_HEIGHT, borderRadius: radius["2xl"], boxShadow: shadow.elev },
  // Every card on the rail one height: the page stretches to the tallest (MESITA-5177).
  fill: { flex: 1 },
  // The pin the rail is on: a 2 pt ink ring over the card.
  ring: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, borderWidth: 2, borderColor: colors.inkRing, borderRadius: radius["2xl"] },
  skeleton: { flexDirection: "row", overflow: "hidden", backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  skeletonPhoto: { flex: 5, borderRadius: 0 },
  skeletonInfo: { flex: 8, gap: STEP, padding: STEP },
  skeletonWords: { gap: 2 },
  skeletonLine: { justifyContent: "center" },
  skeletonSecond: { marginTop: 0 },
  skeletonButtons: { marginTop: "auto", flexDirection: "row", gap: STEP },
  skeletonButton: { flex: 1, height: BUTTON },
  // The Add card: a place card's height, always (MESITA-5292).
  add: {
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 20,
    borderRadius: radius["2xl"],
    // White glass with dark words (MESITA-6967), the button black (Pato, MESITA-7115).
    backgroundColor: colors.addGlass,
    borderWidth: 1,
    borderColor: colors.border,
    boxShadow: shadow.elev,
  },
  // The web's h-full min-h-0 py-3.
  addFill: { flex: 1, paddingVertical: 12 },
  addHead: { ...text.base, lineHeight: text.sm.lineHeight, fontWeight: weight.semibold, letterSpacing: text.base.fontSize * tracking.tight, color: colors.ink, textAlign: "center" },
  // Home's banner is flat: no shadow on Home (Pato, MESITA-6970: "shadows
  // look bad in home"). Search's card keeps one over the map.
  addCompact: { boxShadow: [], flexDirection: "row", justifyContent: "space-between", gap: 12, paddingVertical: 8, paddingLeft: 20, paddingRight: 12 },
  addHeadCompact: { flexShrink: 1, textAlign: "left" },
  addCtaCompact: { marginTop: 0 },
  addLine: { ...text.sm, color: colors.muted, textAlign: "center" },
  addCta: {
    marginTop: 8,
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 20,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
  },
  ctaPressed: { transform: [{ scale: 0.96 }] },
});
