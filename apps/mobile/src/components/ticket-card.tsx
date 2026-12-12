import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon, type IconName } from "@/components/icon";
import type { StatusTone, TicketStatus } from "@/components/status-box";
import { Text } from "@/components/text";
import { colors, pressedStyle, radius, space } from "@/theme";

export type TicketFact = {
  label: string;
  value: string;
  /** A quiet line under the label: "only if a place accepts". */
  sub?: string | null;
  /** The line that adds the others up. */
  strong?: boolean;
  /** A link: the fact opens its own page. */
  onPress?: (() => void) | null;
  /** After the value: a copy button. */
  trailing?: ReactNode;
};

export type TicketCardProps = {
  /** The catalog's word and colour (lib/ticket-status.ts), never a screen's
   *  own. Null until the server has said it: grey, with no word. */
  status: TicketStatus | null;
  /** The one big value: an amount, or a reservation's time. */
  big: string;
  /** One or two lines: what it means now. */
  lines: readonly string[];
  facts: readonly TicketFact[];
};

const BAND = {
  green: { ground: colors.statusGreen, ink: "statusGreenInk", fill: colors.statusGreenInk, icon: "check" },
  amber: { ground: colors.statusAmber, ink: "statusAmberInk", fill: colors.statusAmberInk, icon: "clock" },
  blue: { ground: colors.statusBlue, ink: "statusBlueInk", fill: colors.statusBlueInk, icon: "clock" },
  grey: { ground: colors.border, ink: "ink", fill: colors.ink, icon: "minus" },
  red: { ground: colors.statusRed, ink: "statusRedInk", fill: colors.statusRedInk, icon: "x" },
} as const satisfies Record<StatusTone, { ground: string; ink: string; fill: string; icon: IconName }>;

/** THE TICKET (the Pay canvas Pato approved, MESITA-6794): a band in its
 *  status's colour with the one big value, the notch, then its facts. Every
 *  type of ticket is this card.
 *
 *    <TicketCard status={bid.state} big="MX$500" lines={["No place accepted in time."]}
 *      facts={[{ label: "You paid", value: "MX$0" }]} />
 */
export function TicketCard({ status, big, lines, facts }: TicketCardProps) {
  const band = BAND[status?.tone ?? "grey"];
  return (
    <View style={styles.card}>
      <View style={[styles.band, { backgroundColor: band.ground }]} accessible accessibilityLiveRegion="polite" accessibilityLabel={[status?.label, big, ...lines].filter(Boolean).join(". ")}>
        {status ? <View style={styles.status}>
          <View style={[styles.mark, { backgroundColor: band.fill }]}>
            <Icon name={band.icon} size={14} strokeWidth={3} color={colors.onInk} />
          </View>
          <Text role="payLine" tone={band.ink}>{status.label}</Text>
        </View> : null}
        <Text role="ticketBig" tone={band.ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.center}>{big}</Text>
        {lines.map((line) => (
          <Text key={line} role="strong" tone={band.ink} style={styles.center}>{line}</Text>
        ))}
      </View>
      <View style={styles.facts}>
        <View style={[styles.notch, styles.left]} />
        <View style={[styles.notch, styles.right]} />
        {facts.map((fact) => (
          <Fact key={fact.label} fact={fact} />
        ))}
      </View>
    </View>
  );
}

function Fact({ fact }: { fact: TicketFact }) {
  const role = fact.strong ? "payLine" : "body";
  const body = (
    <>
      <View style={styles.words}>
        <Text role={role}>{fact.label}</Text>
        {fact.sub ? <Text role="small" tone="muted">{fact.sub}</Text> : null}
      </View>
      <Text role={role} style={styles.value}>{fact.onPress ? `${fact.value} ›` : fact.value}</Text>
      {fact.trailing}
    </>
  );
  return fact.onPress ? (
    <Pressable accessibilityRole="link" onPress={fact.onPress} style={({ pressed }) => [styles.fact, styles.tall, pressed && pressedStyle]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.fact}>{body}</View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.paper },
  band: { alignItems: "center", gap: space.xs, paddingHorizontal: space.lg, paddingTop: 18, paddingBottom: 22 },
  status: { flexDirection: "row", alignItems: "center", gap: space.sm },
  mark: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
  facts: { paddingHorizontal: space.lg, paddingTop: 18, paddingBottom: 14, gap: space.sm },
  // Two bites out of the paper, in the page's own grey.
  notch: { position: "absolute", top: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.page },
  left: { left: -10 },
  right: { right: -10 },
  fact: { flexDirection: "row", alignItems: "center", gap: space.md },
  tall: { minHeight: 44 },
  words: { flex: 1, minWidth: 0 },
  value: { flexShrink: 1, maxWidth: "62%", textAlign: "right" },
});
