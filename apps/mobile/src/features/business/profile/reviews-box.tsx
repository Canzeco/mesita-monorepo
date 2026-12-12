import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { SectionCard } from "@/components/section-card";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import type { ProfilePlace } from "./api";
import {
  boxStateLabel,
  hintFor,
  REVIEW_PAGE,
  REVIEW_PREVIEW,
  reviewBoxState,
  reviewDay,
  SORTS,
  sortReviews,
  storedReviews,
  storedSync,
  type ReviewSort,
  type StoredReview,
} from "./reviews";

/** GOOGLE REVIEWS (web-business sections/ReviewsSummary.tsx): one read-only
 *  box. Its state and line, the count, the newest three; "See all" opens
 *  every stored review, sortable, ten at a time. Google's id is staff-only,
 *  so for the team the box reads as armed. */
export function ReviewsBox({ place, staff, lng }: { place: ProfilePlace; staff: boolean; lng: string }) {
  const [all, setAll] = useState(false);
  const sync = storedSync(place.source_sync);
  const armed = staff ? !!place.google_place_id?.trim() : true;
  const state = reviewBoxState(armed, sync.status);
  const reviews = storedReviews(place.google_reviews);
  const preview = sortReviews(reviews, "newest").slice(0, REVIEW_PREVIEW);
  return (
    <SectionCard
      icon="google"
      title="Google Reviews"
      subtitle={hintFor(state, reviews.length > 0 ? "on file" : "No reviews on file.", sync.error, sync.lastSyncedAt)}
      right={
        <Text role="caption" tone="muted">
          {boxStateLabel(state)}
        </Text>
      }
    >
      <View style={styles.body}>
        <Text role="title" tone={reviews.length === 0 ? "muted" : "ink"} style={styles.num}>
          {reviews.length > 0 ? String(reviews.length) : "—"}
        </Text>
        {preview.length > 0 ? (
          <View>
            {preview.map((r, i) => (
              <ReviewItem key={i} review={r} lng={lng} first={i === 0} />
            ))}
          </View>
        ) : null}
        {reviews.length > REVIEW_PREVIEW ? (
          <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={styles.outline}>
            <Text role="small" style={styles.bold}>
              See all {reviews.length} reviews
            </Text>
          </Pressable>
        ) : null}
      </View>
      <Sheet open={all} onClose={() => setAll(false)}>
        <View style={styles.sheetHead}>
          <Text role="strong" style={styles.flex}>
            Google Reviews · {reviews.length}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close reviews" hitSlop={10} onPress={() => setAll(false)}>
            <Icon name="x" size={20} />
          </Pressable>
        </View>
        {all ? <AllReviews reviews={reviews} lng={lng} /> : null}
      </Sheet>
    </SectionCard>
  );
}

function Stars({ value }: { value: number }) {
  const filled = Math.round(Math.min(Math.max(value, 0), 5));
  return (
    <View style={styles.stars} accessible accessibilityLabel={`${filled} of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Icon key={i} name={i < filled ? "star-filled" : "star"} size={12} color={i < filled ? colors.ink : colors.border} />
      ))}
    </View>
  );
}

/** One review: stars, date, the quote held to three lines with More. */
function ReviewItem({ review, lng, first }: { review: StoredReview; lng: string; first: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const long = review.quote.length > 240 || review.quote.includes("\n");
  const when = reviewDay(review.date, lng);
  return (
    <View style={[styles.item, !first && styles.divider]}>
      <View style={styles.meta}>
        {review.rating != null ? <Stars value={review.rating} /> : null}
        {when ? (
          <Text role="caption" tone="muted">
            {when}
          </Text>
        ) : null}
      </View>
      <Text role="small" tone="muted" numberOfLines={expanded ? undefined : 3}>
        {review.quote}
      </Text>
      {long ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setExpanded((v) => !v)}>
          <Text role="caption" style={styles.bold}>
            {expanded ? "Less" : "More"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function AllReviews({ reviews, lng }: { reviews: StoredReview[]; lng: string }) {
  const [sort, setSort] = useState<ReviewSort>("newest");
  const [limit, setLimit] = useState(REVIEW_PAGE);
  const sorted = sortReviews(reviews, sort);
  const shown = sorted.slice(0, limit);
  const rest = sorted.length - shown.length;
  return (
    <>
      <View style={styles.sorts} accessibilityRole="radiogroup" accessibilityLabel="Sort reviews">
        {SORTS.map((o) => {
          const on = sort === o.key;
          return (
            <Pressable
              key={o.key}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => {
                setSort(o.key);
                setLimit(REVIEW_PAGE);
              }}
              style={[styles.sort, on && styles.sortOn]}
            >
              <Text role="caption" tone={on ? "onInk" : "muted"} style={styles.bold}>
                {o.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <ScrollView style={styles.flex}>
        {shown.map((r, i) => (
          <ReviewItem key={`${sort}-${i}`} review={r} lng={lng} first={i === 0} />
        ))}
        {rest > 0 ? (
          <Pressable accessibilityRole="button" onPress={() => setLimit((n) => n + REVIEW_PAGE)} style={[styles.outline, styles.more]}>
            <Text role="small" style={styles.bold}>
              Show {Math.min(REVIEW_PAGE, rest)} more · {rest} left
            </Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  body: { marginTop: space.lg, gap: space.sm },
  num: { fontVariant: ["tabular-nums"] },
  bold: { fontWeight: "600" },
  flex: { flex: 1 },
  item: { paddingVertical: space.md, gap: space.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  meta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space.sm },
  stars: { flexDirection: "row", gap: 2 },
  outline: { alignSelf: "flex-start", height: 36, paddingHorizontal: space.lg, justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
  more: { marginVertical: space.sm },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  sorts: { flexDirection: "row", gap: space.sm },
  sort: { height: 32, paddingHorizontal: space.md, justifyContent: "center", borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
  sortOn: { backgroundColor: colors.ink, borderColor: colors.ink },
});
