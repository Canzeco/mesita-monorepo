import { useMemo, useState } from "react";
import { usePlaceT } from "@/lib/i18n/place-catalog";
import { useLocale, useT } from "@/lib/i18n/useT";
import { ActionSheetIOS, Platform, Pressable, StyleSheet, View } from "react-native";

import { GoogleTile } from "@/components/channel-marks";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import type { PlaceDetail } from "@/generated/shared/place-detail";
import { formatReviewDate } from "@/generated/shared/lib/review-date";
import { colors, radius, space } from "@/theme";

import { EmptyScreen } from "./menu-panel";
import { usePlaceLink } from "./place-link";
import i18n from "@/lib/i18n/config";

const PAGE = 5;
const LONG = 220;
type Sort = "newest" | "best" | "worst";
const SORTS: { key: Sort; label: string }[] = [
  { key: "newest", get label() { return i18n.t("place.label.newest"); } },
  { key: "best", get label() { return i18n.t("place.label.best"); } },
  { key: "worst", get label() { return i18n.t("place.label.worst"); } },
];

/** Google's reviews, the web's GoogleReviewsBox (MESITA-6346): the G and
 *  the privacy line with "Newest ▾" at its end, one white card of rows
 *  split by hairlines, Show more its last row, then Leave a review on
 *  Google as its own white button. No names (MESITA-2916). */
export function Reviews({ place }: { place: PlaceDetail }) {
  const t = useT();
  const pt = usePlaceT();
  const locale = useLocale();
  const [now] = useState(() => Date.now());
  const [shown, setShown] = useState(PAGE);
  const [sort, setSort] = useState<Sort>("newest");
  const reviews = place.google_reviews;
  const sorted = useMemo(
    () =>
      [...reviews].sort((a, b) => {
        if (sort === "best" && a.rating !== b.rating) return b.rating - a.rating;
        if (sort === "worst" && a.rating !== b.rating) return a.rating - b.rating;
        return (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0);
      }),
    [reviews, sort],
  );
  const url = place.reviews_maps.google_review_url;
  const choose = (next: Sort) => {
    setSort(next);
    setShown(PAGE);
  };
  // The web's native select: the phone's own picker on iPhone; Android steps.
  const pick = () => {
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions({ options: [...SORTS.map((o) => o.label), t("app.label.cancel")], cancelButtonIndex: SORTS.length }, (index) => {
        const option = SORTS[index];
        if (option) choose(option.key);
      });
      return;
    }
    const at = SORTS.findIndex((o) => o.key === sort);
    choose(SORTS[(at + 1) % SORTS.length].key);
  };
  if (reviews.length === 0) {
    return (
      <View style={styles.box}>
        <EmptyScreen icon="message-square" title={pt("noReviewsTitle")} line={pt("noReviewsLine")} />
        {url ? <Leave url={url} /> : null}
      </View>
    );
  }
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <GoogleTile tiny />
        <Text role="caption" tone="muted" style={styles.privacy}>{pt("reviewsNamesHidden")}</Text>
        {sorted.length > 1 ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t("place.label.sortReviews")} onPress={pick} hitSlop={14} style={styles.sort}>
            <Text role="button">{SORTS.find((o) => o.key === sort)?.label}</Text>
            <Icon name="chevron-down" size={14} strokeWidth={2.5} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.card}>
        {sorted.slice(0, shown).map((review, index) => (
          <Quote key={`${review.date}-${index}`} first={index === 0} rating={review.rating} date={formatReviewDate(review.date, locale, now)} text={review.quote} />
        ))}
        {shown < sorted.length ? (
          <Pressable accessibilityRole="button" onPress={() => setShown((n) => n + PAGE)} style={[styles.more, styles.rule]}>
            <Text role="label">{t("place.label.showMore")}</Text>
          </Pressable>
        ) : null}
      </View>
      {url ? <Leave url={url} /> : null}
    </View>
  );
}

/** Google's yellow for the earned stars, a pale grey for the rest (review-card-parts.tsx). */
function Stars({ rating }: { rating: number }) {
  const t = useT();
  return (
    <View style={styles.stars} accessible accessibilityLabel={t("place.label.outOf5Stars", { rating })}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Icon key={i} name="star-filled" size={16} strokeWidth={0} color={i < rating ? colors.starOn : colors.starOff} />
      ))}
    </View>
  );
}

function Quote({ first, rating, date, text }: { first: boolean; rating: number; date: string; text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const long = text.length > LONG;
  const clamp = long && !open;
  return (
    <View style={[styles.review, !first && styles.rule]}>
      <View style={styles.reviewHead}>
        <Stars rating={rating} />
        <Text role="caption" tone="muted" style={styles.date}>{date}</Text>
      </View>
      <View style={styles.quote}>
        <Text role="quote" numberOfLines={clamp ? 4 : undefined}>{text}</Text>
        {clamp ? (
          <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.readMore}>
            <Text role="label">{t("place.label.readMore")}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** Leave a review: Google opens through the place's ask-first link, as
 *  every other link here (MESITA-6373). */
function Leave({ url }: { url: string }) {
  const t = useT();
  const openLink = usePlaceLink();
  return (
    <Pressable accessibilityRole="link" onPress={() => openLink(url)} style={({ pressed }) => [styles.leave, pressed && styles.pressed]}>
      <GoogleTile />
      <Text role="label">{t("place.label.leaveAReviewOnGoogle")}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { paddingBottom: space.lg },
  head: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 16 },
  privacy: { flex: 1 },
  sort: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: space.md },
  card: { marginTop: space.md, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper, overflow: "hidden" },
  rule: { borderTopWidth: 1, borderColor: colors.border },
  review: { gap: space.sm, padding: space.lg },
  reviewHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  stars: { flexDirection: "row", gap: 2 },
  date: { flex: 1 },
  quote: { gap: 4 },
  readMore: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
  more: { height: 44, alignItems: "center", justifyContent: "center" },
  // The place button on white (PLACE_BUTTON_CLASS bg-card, mt-3 w-full).
  leave: { marginTop: space.md, height: 44, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", borderRadius: radius.lg, backgroundColor: colors.paper },
  pressed: { transform: [{ scale: 0.99 }] },
});
