import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { openExternal } from "@/lib/open-external";
import { businessColors as colors, space } from "@/theme";

import type { BusinessT } from "../access/words";
import { Pill } from "../components/pill";
import type { ProfilePlace } from "./api";
import { compactCount, statNum, type ChannelKey } from "./model";

// The Profile editor's small pieces (screens/profile-screen.tsx).

/** The grey line under a field: how much of it is used, then its Reset. */
export function Foot({ text, children }: { text: string; children?: ReactNode }) {
  return (
    <View style={styles.foot}>
      <Text role="voucherNote" tone="muted" style={styles.num}>
        {text}
      </Text>
      {children}
    </View>
  );
}

export function IconLabel({ icon, label }: { icon: IconName; label: string }) {
  return (
    <View style={styles.inline}>
      <Icon name={icon} size={16} color={colors.muted} />
      <Text role="small" tone="muted">
        {label}
      </Text>
    </View>
  );
}

/** "Open": a web address, a phone; a bare host gets https://. */
export function OpenPill({ href }: { href: string }) {
  const url = /^(https?|tel|mailto|sms):/i.test(href.trim()) ? href.trim() : `https://${href.trim()}`;
  return <Pill label="Open" hint={`Open ${href}`} onPress={() => void openExternal(url)} />;
}

/** The number a link earns, on a quiet line under it; nothing with none. */
export function ChannelStat({ channel, place, t, lng }: { channel: ChannelKey; place: ProfilePlace; t: BusinessT; lng: string }) {
  const dec = (x: number, d: number) => x.toLocaleString(lng === "en" ? "en-US" : lng, { minimumFractionDigits: d, maximumFractionDigits: d });
  let body: ReactNode = null;
  let spoken = "";
  if (channel === "google_maps_url") {
    const stars = statNum(place.google_stars_overall);
    const n = statNum(place.google_review_count);
    if (stars != null || n != null) {
      spoken = [stars != null ? t("profile.googleRating", { stars: dec(stars, 1) }) : null, n != null ? t("profile.reviewCount", { count: n, n: n.toLocaleString() }) : null].filter(Boolean).join(", ");
      body = (
        <>
          {stars != null ? (
            <View style={styles.inline}>
              <Text role="voucherNote" style={styles.bold}>
                {dec(stars, 1)}
              </Text>
              <Icon name="star-filled" size={12} color={colors.ink} />
            </View>
          ) : null}
          {n != null ? (
            <Text role="voucherNote" tone="muted" numberOfLines={1}>
              {t("profile.reviewsShort", { count: n, n: compactCount(n, lng) })}
            </Text>
          ) : null}
        </>
      );
    }
  } else if (channel === "foursquare_url") {
    const score = statNum(place.foursquare_popularity);
    if (score != null) {
      spoken = t("profile.foursquareScore", { score: dec(score, 3) });
      body = (
        <>
          <Text role="voucherNote" style={styles.bold}>
            {dec(score, 3)}
          </Text>
          <Text role="voucherNote" tone="muted">
            {t("profile.scoreWord")}
          </Text>
        </>
      );
    }
  } else if (channel === "instagram_url" || channel === "facebook_url") {
    const n = statNum(channel === "instagram_url" ? place.instagram_followers_count : place.facebook_followers);
    if (n != null) {
      spoken = t("profile.followersSpoken", { network: channel === "instagram_url" ? "Instagram" : "Facebook", n: n.toLocaleString() });
      body = (
        <>
          <Text role="voucherNote" style={styles.bold}>
            {compactCount(n, lng)}
          </Text>
          <Text role="voucherNote" tone="muted" numberOfLines={1}>
            {t("profile.followersWord", { count: n })}
          </Text>
        </>
      );
    }
  } else {
    return null;
  }
  if (!body) return null;
  return (
    <View accessible accessibilityLabel={spoken} style={styles.stat}>
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { flexDirection: "row", alignItems: "center", gap: space.sm },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: space.md, rowGap: space.xs, paddingTop: 6 },
  bold: { fontWeight: "600" },
  num: { fontVariant: ["tabular-nums"] },
  stat: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 6 },
});
