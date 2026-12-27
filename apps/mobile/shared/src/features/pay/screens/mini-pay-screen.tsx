import type { ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { MiniBand } from "@/features/notifications";
import { PoweredBy } from "@/features/wallet";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space, weight } from "@/theme";

import type { PayDoor } from "../places";
import { useOpenBillPlace } from "../use-open-bill";

// MESITA MINI'S PAY (Pato, 2026-12-26: "Pay just show the three buttons with
// no cards below. Pay Bill. Buy Credits. Send Gift"): three tiles, each in its
// own color, and nothing else. The cards are the Wallet's; Tickets and Payment
// methods are on Me.

export function MiniPayScreen({ onList, onCode, onGift }: {
  /** Pay Bill or Buy Credits: that tile's list of the guest's places. */
  onList: (door: PayDoor) => void;
  /** The bill that waits for the guest, at its place. */
  onCode: (placeId: string) => void;
  onGift: () => void;
}) {
  const t = useT();
  const billPlace = useOpenBillPlace(true);
  return (
    <View style={styles.page}>
      <MiniBand active="pay" />
      <ScrollView contentContainerStyle={styles.content}>
        <Tile
          testID="pay-bill"
          tall
          ground={colors.buttonMain}
          tone="ink"
          mark={<Icon strokeWidth={2.25} name="qr" size={24} color={colors.buttonMain} />}
          title={t(billPlace ? "pay.tile.seeBill" : "pay.payBill")}
          line={t("pay.tile.pay")}
          onPress={() => (billPlace ? onCode(billPlace) : onList("pay"))}
        />
        <Tile
          ground={colors.prepay}
          tone="onPrepay"
          mark={<Text role="title" tone="prepay" style={styles.percent}>%</Text>}
          title={t("app.label.buyCredits")}
          line={t("pay.tile.prepay")}
          onPress={() => onList("prepay")}
        />
        <Tile
          testID="gift-credits"
          ground={colors.giftWash}
          tone="giftInk"
          mark={<Icon strokeWidth={2.25} name="gift" size={24} color={colors.giftWash} />}
          title={t("pay.label.sendGift")}
          line={t("pay.tile.gift")}
          onPress={onGift}
        />
        <PoweredBy />
      </ScrollView>
    </View>
  );
}

/** One of the three: its mark in a circle of the words' color, then its name
 *  and what it does, at the foot. */
function Tile({ ground, tone, mark, title, line, tall = false, onPress, testID }: {
  ground: string;
  tone: "ink" | "onPrepay" | "giftInk";
  mark: ReactNode;
  title: string;
  line: string;
  tall?: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      testID={testID}
      accessibilityLabel={`${title}. ${line}`}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, tall && styles.tall, { backgroundColor: ground }, pressed && pressedStyle]}
    >
      <View style={[styles.mark, { backgroundColor: colors[tone] }]}>{mark}</View>
      <View>
        <Text role="payTitle" tone={tone} numberOfLines={1} adjustsFontSizeToFit>{title}</Text>
        <Text role="note" tone={tone} numberOfLines={2}>{line}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { flexGrow: 1, padding: space.lg, gap: space.md },
  tile: { flexGrow: 3, minHeight: 132, justifyContent: "space-between", gap: space.md, padding: space.lg, borderRadius: radius.panel },
  tall: { flexGrow: 4, minHeight: 168 },
  mark: { width: 48, height: 48, borderRadius: radius.full, alignItems: "center", justifyContent: "center" },
  percent: { fontWeight: weight.bold },
});
