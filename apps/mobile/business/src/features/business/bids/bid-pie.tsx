import { StyleSheet, View } from "react-native";
import Svg, { Circle } from "react-native-svg";

import { Text } from "@/components/text";
import { moneyLabel } from "@/generated/shared/lib/money";
import { businessColors as colors } from "@/theme";

// THE BID'S PIE (MESITA-6544, the web's bids/BidPie.tsx): one donut of the
// credit the place gives. Green, the cash it gets now (place_cents); red,
// the rest (give_cents); "Credits MX$1,704" in the middle. The arcs are
// drawing only; every amount is the server's. One label says all three.

const R = 42;
const C = 2 * Math.PI * R;

export function BidPie({
  placeCents,
  creditCents,
  currency,
  label,
  size = 140,
}: {
  placeCents: number;
  creditCents: number;
  currency: string;
  label: string;
  size?: number;
}) {
  const cash = creditCents > 0 ? Math.min(1, Math.max(0, placeCents / creditCents)) : 0;
  const green = cash * C;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={styles.turn}>
        <Circle cx="50" cy="50" r={R} fill="none" strokeWidth={12} stroke={colors.statusRedInk} />
        {creditCents > 0 ? (
          <Circle cx="50" cy="50" r={R} fill="none" strokeWidth={12} stroke={colors.statusGreenInk} strokeDasharray={`${green} ${C - green}`} />
        ) : null}
      </Svg>
      <View style={styles.center} pointerEvents="none">
        <Text role="caption" tone="muted">
          Credits
        </Text>
        <Text role="strong" style={styles.num}>
          {moneyLabel(creditCents, currency.toUpperCase())}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  turn: { transform: [{ rotate: "-90deg" }] },
  center: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  num: { fontVariant: ["tabular-nums"] },
});
