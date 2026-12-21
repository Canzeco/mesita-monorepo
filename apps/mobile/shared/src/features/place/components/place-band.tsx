import { Pressable, StyleSheet, View } from "react-native";

import { FacebookTile, GoogleTile, InstagramTile, WhatsAppChannelMark } from "@/components/channel-marks";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { buttonHeight, colors, pressedSoft, radius, space, tileHeight } from "@/theme";
import type { ChannelStat } from "@/generated/shared/components/place-detail/channel-stats";

// The place screen's band pieces (screens/place-screen.tsx): a count, a fact, a tile.

/** One of the web's three counts (profile-summary-parts.tsx's
 *  ProfileStat, from channel-stats.ts): the network's 24pt tile, 6pt over
 *  one bold 16pt line, the unit glyph hugging the number on its left
 *  (MESITA-3447). No number: the mark fades and the line is a muted "-"; a
 *  screen reader hears why. */
export function Stat({ stat }: { stat: ChannelStat }) {
  const t = useT();
  const none = stat.mention === true;
  const unit = stat.key === "google" ? "user-star" : "users";
  // The web's ProfileStat aria-label: "8.6K Google reviews", "115K
  // Instagram followers"; no number, "Google, not connected" (MESITA-6373).
  const why = stat.spoken === "not connected" ? "place.stat.notConnected" : stat.spoken === "no reviews" ? "place.stat.noReviews" : "place.stat.noCount";
  const spoken = none
    ? t("place.stat.none", { channel: stat.name, why: t(why) })
    : t(stat.key === "google" ? "place.stat.reviews" : "place.stat.followers", { value: stat.value, channel: stat.label });
  return (
    <View accessible accessibilityLabel={spoken} style={styles.stat}>
      {stat.key === "google" ? <GoogleTile faded={none} /> : stat.key === "instagram" ? <InstagramTile faded={none} /> : <FacebookTile faded={none} />}
      <View style={styles.statLine}>
        <Icon name={unit} size={16} strokeWidth={2.5} color={none ? colors.muted : colors.ink} />
        <Text role="statValue" tone={none ? "muted" : "ink"} numberOfLines={1}>{stat.value}</Text>
      </View>
    </View>
  );
}

/** An outlined fact (PLACE_OUTLINE_CHIP_CLASS): 30pt, an 8pt corner, a
 *  16pt glyph, 13pt semibold ink. `narrow`: the zone's 180pt cap. */
export function Fact({ icon, iconColor, label, narrow = false }: { icon: IconName; iconColor?: string; label: string; narrow?: boolean }) {
  return (
    <View style={styles.fact}>
      <Icon name={icon} size={16} strokeWidth={2} color={iconColor ?? colors.muted} />
      <Text role="chip" numberOfLines={1} style={[styles.factLabel, narrow && styles.factNarrow]}>{label}</Text>
    </View>
  );
}

/** A grey tile. Without `onPress` it is off: faded, and a tap does nothing. */
export function Black({ label, spoken, icon, liked = false, whatsapp = false, onPress }: { label: string; spoken?: string; icon: "heart" | "map" | "phone" | "share-2" | "store"; liked?: boolean; whatsapp?: boolean; onPress?: () => void }) {
  const off = !onPress;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken ?? label}
      accessibilityState={icon === "heart" ? { selected: liked } : off ? { disabled: true } : undefined}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [styles.black, off && styles.blackOff, pressed && pressedSoft]}
    >
      {whatsapp ? (
        <WhatsAppChannelMark size={18} />
      ) : liked ? (
        <View>
          <Icon name="heart" size={18} strokeWidth={2.25} color={colors.danger} fill />
          <View style={StyleSheet.absoluteFill}>
            <Icon name="heart" size={18} strokeWidth={2.25} color={colors.onInk} />
          </View>
        </View>
      ) : (
        <Icon strokeWidth={2.25} name={icon} size={18} color={colors.onInk} />
      )}
      <Text role="button" tone="onInk" numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stat: { flex: 1, minWidth: 0, alignItems: "center", gap: space.sm },
  statLine: { height: 24, flexDirection: "row", alignItems: "center", gap: 2 },
  fact: { flexDirection: "row", alignItems: "center", gap: space.sm, height: buttonHeight.small, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, paddingHorizontal: space.sm, maxWidth: "100%" },
  factLabel: { flexShrink: 1 },
  factNarrow: { maxWidth: 180 },
  // The web's 52pt dark-grey tile (ProfileActions.tsx h-13 rounded-lg).
  black: { flex: 1, minWidth: 0, backgroundColor: colors.tile, borderRadius: radius.lg, height: tileHeight, alignItems: "center", justifyContent: "center", gap: space.xs, paddingHorizontal: space.xs },
  blackOff: { opacity: 0.5 },
});
