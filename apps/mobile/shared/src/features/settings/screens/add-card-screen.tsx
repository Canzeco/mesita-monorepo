import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ScrollView, StyleSheet } from "react-native";
import { CardField, confirmSetupIntent, type CardFieldInput } from "@stripe/stripe-react-native";

import { Button } from "@/components/button";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { EdgeError } from "@/lib/edge";
import { startStripe } from "@/lib/stripe";
import { colors, radius, space } from "@/theme";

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

  return (
    <ScrollView contentContainerStyle={styles.page}>
      {phase.kind === "loading" ? <Skeleton style={styles.field} /> : null}
      {phase.kind === "failed" ? (
        <>
          <Text role="body">{t(phase.line, { max: MAX_SAVED_CARDS })}</Text>
          <Button
            label="Retry"
            kind="secondary"
            onPress={() => {
              setPhase({ kind: "loading" });
              setInlineError(null);
              setAttempt((n) => n + 1);
            }}
          />
        </>
      ) : null}
      {phase.kind === "ready" || phase.kind === "saving" ? (
        <CardField
          postalCodeEnabled={false}
          style={styles.cardField}
          onCardChange={(card: CardFieldInput.Details) => setComplete(card.complete)}
          disabled={phase.kind === "saving"}
        />
      ) : null}
      {inlineError ? <Text role="small" tone="danger">{inlineError}</Text> : null}
      <Button
        label={phase.kind === "saving" ? "Saving…" : "Save card"}
        onPress={() => void save()}
        busy={phase.kind === "saving"}
        disabled={phase.kind !== "ready" || !complete}
      />
      <Text role="small" tone="muted">{t("me.methods.keptByStripe")}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.md },
  field: { height: 50, borderRadius: radius.lg },
  cardField: { height: 50, borderRadius: radius.lg, backgroundColor: colors.fill },
});
