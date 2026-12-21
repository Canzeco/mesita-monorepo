import { Pressable, StyleSheet, View } from "react-native";

import { DS } from "@/generated/design-system";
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
  /** A long value stays on one line, cut in its middle: a link. */
  oneLine?: boolean;
  /** The fact opens its page, or copies itself; `spoken` says which. */
  onPress?: (() => void) | null;
  spoken?: string;
};

export type TicketCardProps = {
  /** The catalog's word and colour (lib/ticket-status.ts), never a screen's
   *  own. Null until the server has said it: grey, with no word. */
  status: TicketStatus | null;
  /** The one big value: an amount, or a reservation's time. */
  big: string;
  /** What it means now, one sentence a line: a "\n" in the words breaks it. */
  lines: readonly string[];
  facts: readonly TicketFact[];
  /** On a grey page (Reserve's) the paper is white and the bites are grey. */
  onGrey?: boolean;
};

const BAND = {
  green: { ground: colors.statusGreen, ink: "statusGreenInk", fill: colors.statusGreenInk, icon: "check" },
  amber: { ground: colors.statusAmber, ink: "statusAmberInk", fill: colors.statusAmberInk, icon: "clock" },
  blue: { ground: colors.statusBlue, ink: "statusBlueInk", fill: colors.statusBlueInk, icon: "clock" },
  grey: { ground: DS.color.statusGrey, ink: "statusGreyInk", fill: colors.statusGreyInk, icon: "minus" },
  red: { ground: colors.statusRed, ink: "statusRedInk", fill: colors.statusRedInk, icon: "x" },
} as const satisfies Record<StatusTone, { ground: string; ink: string; fill: string; icon: IconName }>;

/** The two statuses whose mark is not their colour's. */
const MARK: Record<string, IconName> = { calling: "phone", disputed: "exclamation" };

/** THE TICKET (the Pay canvas Pato approved, MESITA-6794): a band in its
 *  status's colour with the one big value, the notch, then its facts. Every
 *  type of ticket is this card. It wears the design system's TicketCard
 *  (MESITA-7522): the band in the status's soft fill, the value `money-large`.
 *
 *    <TicketCard status={bid.state} big="MX$500" lines={["No place accepted in time."]}
 *      facts={[{ label: "You paid", value: "MX$0" }]} />
 */
export function TicketCard({ status, big, lines, facts, onGrey = false }: TicketCardProps) {
  const band = BAND[status?.tone ?? "grey"];
  const said = lines.flatMap((line) => line.split("\n"));
  return (
    <View style={[styles.card, onGrey && styles.white]}>
      <View style={[styles.band, { backgroundColor: band.ground }]} accessible accessibilityLiveRegion="polite" accessibilityLabel={[status?.label, big, ...said].filter(Boolean).join(". ")}>
        {status ? <View style={styles.status}>
          <View style={[styles.mark, { backgroundColor: band.fill }]}>
            <Icon name={MARK[status.key ?? ""] ?? band.icon} size={14} strokeWidth={3} color={colors.onInk} />
          </View>
          <Text role="payLine" tone={band.ink}>{status.label}</Text>
        </View> : null}
        <Text role="ticketBig" tone={band.ink} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={styles.center}>{big}</Text>
        {said.length > 0 ? (
          <View>
            {said.map((line) => (
              <Text key={line} role="ticketLine" tone={band.ink} style={styles.center}>{line}</Text>
            ))}
          </View>
        ) : null}
      </View>
      <View style={[styles.facts, facts.length === 0 && styles.none]}>
        <View style={[styles.notch, styles.left, onGrey && styles.grey]} />
        <View style={[styles.notch, styles.right, onGrey && styles.grey]} />
        {facts.map((fact) => (
          <Fact key={fact.label} fact={fact} />
        ))}
      </View>
    </View>
  );
}

function Fact({ fact }: { fact: TicketFact }) {
  const role = fact.strong ? "payLine" : "ticketFact";
  const body = (
    <>
      <View style={styles.words}>
        <Text role={role}>{fact.label}</Text>
        {fact.sub ? <Text role="small" tone="muted">{fact.sub}</Text> : null}
      </View>
      <Text role={role} numberOfLines={fact.oneLine ? 1 : undefined} ellipsizeMode="middle" style={styles.value}>{fact.value}</Text>
    </>
  );
  return fact.onPress ? (
    <Pressable accessibilityRole="button" accessibilityLabel={fact.spoken ?? `${fact.label}, ${fact.value}`} hitSlop={{ top: space.xs, bottom: space.xs }} onPress={fact.onPress} style={({ pressed }) => [styles.fact, pressed && pressedStyle]}>
      {body}
    </Pressable>
  ) : (
    <View style={styles.fact}>{body}</View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.xl, overflow: "hidden", backgroundColor: colors.page },
  band: { alignItems: "center", gap: space.xs, paddingHorizontal: space.lg, paddingTop: 18, paddingBottom: 22 },
  status: { flexDirection: "row", alignItems: "center", gap: space.sm },
  mark: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
  facts: { paddingHorizontal: space.lg, paddingTop: 18, paddingBottom: 14, gap: space.sm },
  none: { paddingTop: 0 },
  // Two bites out of the paper, in the page's own white.
  notch: { position: "absolute", top: -10, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.paper },
  white: { backgroundColor: colors.paper },
  grey: { backgroundColor: colors.page },
  left: { left: -10 },
  right: { right: -10 },
  fact: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  words: { flex: 1, minWidth: 0 },
  value: { flexShrink: 1, maxWidth: "62%", textAlign: "right" },
});
