import { StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Text } from "@/components/text";
import { whenLine } from "@/features/reservations";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import type { AskProposal } from "../api";

export type ProposalState = { kind: "open" } | { kind: "sending" } | { kind: "failed"; message: string } | { kind: "sent"; reservationId: string };

/** What will be sent, in full, over the one button that sends it. An older
 *  card (`live` false) keeps its words and loses its button. */
export function ProposalCard({ proposal: p, state, live, onSend, onOpen }: {
  proposal: AskProposal;
  state: ProposalState;
  live: boolean;
  onSend: () => void;
  onOpen: (reservationId: string) => void;
}) {
  const t = useT();
  return (
    <View style={styles.card} testID="ask-proposal">
      <Text role="caption" tone="muted">{t(`search.ask.${p.kind}.title`)}</Text>
      <Text role="strong">{p.place_name}</Text>
      <Text role="small">{whenLine(p.reserved_at, p.timezone)}</Text>
      <Text role="small">{t("search.ask.people", { count: p.party_size })}</Text>
      {p.kind === "book" ? <Text role="small">{t("search.ask.under", { name: `${p.first_name} ${p.last_name}` })}</Text> : null}
      {p.kind === "book" && p.notes ? <Text role="small" tone="muted">{p.notes}</Text> : null}
      {p.kind === "change" && live && state.kind !== "sent" ? <Text role="small" tone="muted">{t("search.ask.change.counts")}</Text> : null}
      {state.kind === "failed" ? <Text role="small" tone="danger" accessibilityRole="alert">{state.message}</Text> : null}
      {state.kind === "sent" ? (
        <>
          <Text role="small" tone="muted">{t(`search.ask.${p.kind}.sent`)}</Text>
          <Button kind="grey" label={t("search.ask.see")} onPress={() => onOpen(state.reservationId)} />
        </>
      ) : live ? (
        <Button kind={p.kind === "cancel" ? "danger" : "primary"} label={t(`search.ask.${p.kind}.button`)} busy={state.kind === "sending"} onPress={onSend} testID="ask-send-proposal" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.xs, padding: space.lg, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.paper },
});
