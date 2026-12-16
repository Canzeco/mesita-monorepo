import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ScrollView, StyleSheet, View } from "react-native";
import { CardField, confirmSetupIntent, type CardFieldInput } from "@stripe/stripe-react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { startStripe } from "@/lib/stripe";
import { colors, radius, space, type } from "@/theme";

import { CARD_REFUSAL, MAX_SAVED_CARDS, startCardSetup } from "../hub";
import { useT } from "@/lib/i18n/useT";

// ADD A CARD, NATIVELY (MESITA-5399, the web's AddCardSheet/useAddCard):
// one SetupIntent on the guest's platform customer (consumer-card-add),
// Stripe's native CardField takes the number (Mesita never sees it), and
// confirmSetupIntent runs the bank check inline. Nothing is charged. On
// success the caller gets the new card's id and the cards list is reread.

type Phase = { kind: "loading" } | { kind: "failed"; line: string } | { kind: "ready" } | { kind: "saving" };

function refusalLine(err: unknown): string {
  const code = err instanceof EdgeError ? err.code : null;
  return (code && CARD_REFUSAL[code]) || CARD_REFUSAL.setup_failed;
}

export function AddCardScreen({ onSaved }: { onSaved: (paymentMethodId: string) => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [complete, setComplete] = useState(false);
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const clientSecret = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const setup = await startCardSetup();
        if (cancelled) return;
        await startStripe({ publishableKey: setup.publishableKey });
        if (cancelled) return;
        clientSecret.current = setup.clientSecret;
        setPhase({ kind: "ready" });
      } catch (err) {
        if (!cancelled) setPhase({ kind: "failed", line: refusalLine(err) });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const save = async () => {
    const secret = clientSecret.current;
    if (!secret || phase.kind !== "ready" || !complete) return;
    setPhase({ kind: "saving" });
    setInlineError(null);
    try {
      const { setupIntent, error } = await confirmSetupIntent(secret, { paymentMethodType: "Card" });
      if (error) {
        setInlineError(error.message ?? t("me.methods.bankDeclined"));
        setPhase({ kind: "ready" });
        return;
      }
      const id = setupIntent?.paymentMethod?.id ?? setupIntent?.paymentMethodId ?? null;
      if (!id) throw new Error("no_payment_method");
      // Me's list, and Pay's (Pay Bill, a bid, Method) with it (MESITA-6785).
      await Promise.all([["cards"], ["pay-method"], ["pay-card"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
      onSaved(id);
    } catch {
      setInlineError(t("me.methods.saveFailed"));
      setPhase({ kind: "ready" });
    }
  };

  if (phase.kind === "failed") {
    return (
      <View style={[styles.fill, styles.failed]} accessibilityLiveRegion="polite">
        <View style={styles.disc}>
          <Icon name="card" size={28} strokeWidth={2} color={colors.muted} />
        </View>
        <Text role="strong" style={styles.center}>{t(phase.line, { max: MAX_SAVED_CARDS })}</Text>
        <Button
          label="Retry"
          pill
          onPress={() => {
            setPhase({ kind: "loading" });
            setInlineError(null);
            setAttempt((n) => n + 1);
          }}
        />
      </View>
    );
  }
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      {phase.kind === "loading" ? (
        <Skeleton style={styles.field} />
      ) : (
        // The frame is ours: Stripe's field draws no border of its own.
        <View style={[styles.field, styles.frame]}>
          <CardField
            autofocus
            postalCodeEnabled={false}
            cardStyle={{ backgroundColor: colors.paper, textColor: colors.ink, placeholderColor: colors.muted, textErrorColor: colors.danger, fontSize: type.body.fontSize }}
            style={styles.cardField}
            onCardChange={(card: CardFieldInput.Details) => setComplete(card.complete)}
            disabled={phase.kind === "saving"}
          />
        </View>
      )}
      {inlineError ? <Text role="small" tone="danger" accessibilityLiveRegion="polite">{inlineError}</Text> : null}
      <Button
        label="Save card"
        pill
        onPress={() => void save()}
        busy={phase.kind === "saving"}
        disabled={phase.kind !== "ready" || !complete}
      />
      <Text role="small" tone="muted" style={styles.center}>{t("me.methods.keptByStripe")}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.paper },
  page: { padding: space.lg, gap: space.lg },
  field: { height: 56, borderRadius: radius.xl },
  frame: { borderWidth: 1, borderColor: colors.border, justifyContent: "center", paddingHorizontal: space.xs, overflow: "hidden" },
  cardField: { height: 50 },
  failed: { alignItems: "center", justifyContent: "center", gap: space.lg, padding: space.xl },
  disc: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  center: { textAlign: "center" },
});
