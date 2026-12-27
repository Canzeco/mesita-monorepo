import { useRouter, type Href } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CountBubble } from "@/components/count-bubble";
import { Icon, type IconName } from "@/components/icon";
import { Text } from "@/components/text";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

// MESITA MINI'S HEADER (Pato, 2026-12-26: "like apple wallet here. no top
// menu. just some header that says Mesita. then some small menu that says pay
// and me in the same header"; then "better header more contrast"): a dark band
// from the top of the phone, the wordmark at its left, Pay and Me at its
// right. Mini has no bottom bar; this is how its three pages are reached.

/** Mini's three pages: MINI_TABS (lib/route-map.ts), which a component may not import. */
type MiniPage = "wallet" | "pay" | "me";

const PATH: Record<MiniPage, Href> = { wallet: "/", pay: "/pay", me: "/me" };

export function MiniHeader({ active, pay, unseen }: {
  active: MiniPage;
  /** Payments on: with them off there is no Pay page (MESITA-7700). */
  pay: boolean;
  /** What is new on Me's cells. */
  unseen: number;
}) {
  const t = useT();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const open = (page: MiniPage) => {
    if (page !== active) router.navigate(PATH[page]);
  };
  return (
    <View style={[styles.band, { paddingTop: insets.top }]}>
      <View style={styles.row}>
        <Pressable
          accessibilityRole={active === "wallet" ? "header" : "link"}
          accessibilityLabel={t("pay.mini.title")}
          hitSlop={space.sm}
          onPress={() => open("wallet")}
          style={({ pressed }) => pressed && active !== "wallet" && pressedStyle}
        >
          <Text role="wordmark" tone="onInk">
            mesita<Text role="wordmark" tone="brand">.</Text>
          </Text>
        </Pressable>
        <View style={styles.pills}>
          {pay ? <Pill icon="qr" label={t("app.label.pay")} lit={active === "pay"} onPress={() => open("pay")} /> : null}
          <Pill
            icon="user"
            label={t("app.label.me")}
            spoken={unseen > 0 ? `${t("app.label.me")}, ${t("me.spoken.unseen", { count: unseen })}` : undefined}
            lit={active === "me"}
            count={unseen}
            onPress={() => open("me")}
          />
        </View>
      </View>
    </View>
  );
}

function Pill({ icon, label, spoken, lit, count = 0, onPress }: { icon: IconName; label: string; spoken?: string; lit: boolean; count?: number; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={spoken ?? label}
      accessibilityState={{ selected: lit }}
      hitSlop={space.xs}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, lit && styles.lit, pressed && pressedStyle]}
    >
      <Icon name={icon} size={16} strokeWidth={2.25} color={lit ? colors.ink : colors.onInk} />
      <Text role="label" tone={lit ? "ink" : "onInk"} maxFontSizeMultiplier={1.3}>{label}</Text>
      {count > 0 ? (
        <View style={styles.bubble}>
          <CountBubble count={count} />
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  band: { backgroundColor: colors.ink },
  row: { minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm, paddingHorizontal: space.lg },
  pills: { flexDirection: "row", gap: space.sm },
  pill: { minHeight: 36, flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.md, borderRadius: radius.full, backgroundColor: colors.onInkWash },
  lit: { backgroundColor: colors.brand },
  bubble: { position: "absolute", top: -8, right: -6 },
});
