import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Platform, Pressable, ScrollView, StyleSheet } from "react-native";
import { isPlatformPaySupported } from "@stripe/stripe-react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { useErrorCopy } from "@/lib/error-copy";
import { colors, space } from "@/theme";

import { CARD_REFUSAL, listCards, MAX_SAVED_CARDS, setPayMethod, type PayMethod } from "../hub";

// PAYMENT METHODS (MESITA-5399, the web's PaymentMethodsPage, MESITA-4526):
// one list of rows — the saved card(s), Apple Pay, Google Pay — each with a
// radio for the guest's default way to pay. Apple Pay needs a real merchant
// id (app.config.ts's merchantIdentifier is empty, MESITA-4944) that Pato
// has not supplied yet, so its row always reads "Not available yet" on this
// build rather than risk a native call with no merchant configured. Google
// Pay is checked for real with the SDK's own isPlatformPaySupported.

/** Whether this phone's Google Pay wallet is ready, asked once and cached;
 *  a native failure (no Play Services, SDK not yet initialized) reads as
 *  "not on this phone" rather than throwing (MESITA-5399 §4). */
function useGooglePaySupport(testMode: boolean) {
  return useQuery({
    queryKey: ["google-pay-supported", testMode],
    queryFn: () => isPlatformPaySupported({ googlePay: { testEnv: testMode } }).catch(() => false),
    enabled: Platform.OS === "android",
    staleTime: Infinity,
  });
}

export function CardScreen({ onOpen, onAddCard }: { onOpen: (id: string) => void; onAddCard: () => void }) {
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ["cards"], queryFn: ({ signal }) => listCards(signal) });
  const copy = useErrorCopy(query.error);
  const googlePay = useGooglePaySupport(query.data?.testMode ?? false);
  // The guest's last pick here, shown before the server answers and kept
  // after (the web's `picked`, PaymentMethodsPage.tsx).
  const [picked, setPicked] = useState<PayMethod | null>(null);
  const [saving, setSaving] = useState(false);
  const [said, setSaid] = useState<string | null>(null);

  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) return <ErrorState title="Couldn't load your cards." message="Check your connection and try again." offline={copy.offline} requestId={copy.requestId} onRetry={() => void query.refetch()} />;

  const { cards, testMode, payMethod } = query.data;
  const checked = picked ?? payMethod;

  const choose = (next: PayMethod) => {
    if (saving || checked === next) return;
    setSaid(null);
    const before = picked;
    setPicked(next);
    setSaving(true);
    void setPayMethod(next)
      .then(() => queryClient.invalidateQueries({ queryKey: ["cards"] }))
      .catch((err: unknown) => {
        setPicked(before);
        const code = err instanceof EdgeError ? err.code : "";
        setSaid((code && CARD_REFUSAL[code]) || "Couldn't save your default. Try again.");
      })
      .finally(() => setSaving(false));
  };

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {testMode ? <Text role="small" tone="muted">Test mode. No real money is moving.</Text> : null}
      {cards.length === 0 ? <Text role="body">No card saved</Text> : null}
      {cards.map((card) => {
        const brand = card.brand ? card.brand.charAt(0).toUpperCase() + card.brand.slice(1) : "Card";
        const exp = card.expired ? "Expired" : card.inUse ? `Expires ${card.exp} · Pays your Premier plan` : card.exp ? `Expires ${card.exp}` : "";
        const on = checked === "card" && !card.expired;
        return (
          <Pressable key={card.id} accessibilityRole="button" onPress={() => onOpen(card.id)} style={styles.row}>
            <Row
              title={`${brand} ···· ${card.last4}`}
              line={exp}
              radio={card.expired ? null : { on, onPick: () => choose("card") }}
              saving={saving}
            />
          </Pressable>
        );
      })}
      {Platform.OS === "ios" ? (
        <Row title="Apple Pay" line="Not available yet" radio={null} saving={saving} />
      ) : null}
      {Platform.OS === "android" ? (
        <Row
          title="Google Pay"
          line={googlePay.data ? "On this phone" : "Not on this phone"}
          radio={googlePay.data ? { on: checked === "google_pay", onPick: () => choose("google_pay") } : null}
          saving={saving}
        />
      ) : null}
      {said ? <Text role="small" tone="danger">{said}</Text> : null}
      {cards.length < MAX_SAVED_CARDS ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Add card" onPress={onAddCard} style={styles.addRow}>
          <Icon name="plus" size={16} strokeWidth={2.25} color={colors.ink} />
          <Text role="strong">Add card</Text>
        </Pressable>
      ) : null}
      <Text role="small" tone="muted">Your default is picked for you when you pay. Stripe keeps the card number; Mesita only sees the last four digits.</Text>
    </ScrollView>
  );
}

function Row({
  title,
  line,
  radio,
  saving,
}: {
  title: string;
  line: string;
  radio: { on: boolean; onPick: () => void } | null;
  saving: boolean;
}) {
  return (
    <>
      <Text role="body">{title}</Text>
      <Text role="caption" tone={radio?.on ? "ink" : "muted"}>
        {radio?.on ? "Default · " : ""}
        {line}
      </Text>
      {radio ? (
        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ checked: radio.on, disabled: saving }}
          accessibilityLabel={`Make ${title} your default`}
          disabled={saving}
          onPress={radio.onPick}
        >
          <Text role="body" tone={radio.on ? "ink" : "muted"}>
            {radio.on ? "● Default" : "○ Make default"}
          </Text>
        </Pressable>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { padding: space.lg, gap: space.md },
  row: { gap: space.xs },
  addRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
});
