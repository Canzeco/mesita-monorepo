import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Platform, StyleSheet, View } from "react-native";
import {
  initPaymentSheet,
  PaymentSheet,
  PaymentSheetError,
  presentPaymentSheet,
  retrieveSetupIntent,
} from "@stripe/stripe-react-native";

import { Button } from "@/components/button";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { Window } from "@/components/window";
import { EdgeError } from "@/lib/edge";
import { startStripe, stripeReturnUrl } from "@/lib/stripe";
import { buttonHeight, colors, radius, space } from "@/theme";

import { CARD_REFUSAL, MAX_SAVED_CARDS, startCardSetup } from "../cards";
import { useT } from "@/lib/i18n/useT";

// ADD A CARD IS STRIPE'S SHEET (Pato, MESITA-7181: one field on an empty page
// looked unfinished): one SetupIntent on the guest's platform customer
// (consumer-card-add), then Stripe's own card sheet slides up over the page
// that asked, in Mesita's font and colours. Stripe's sheet takes the number
// (Mesita never sees it), says what is wrong with it and runs the bank check.
// Nothing is charged. The route is a transparent modal, so there is no page
// behind the sheet: closing it returns to where the guest was.

type Phase = { kind: "loading" } | { kind: "open" } | { kind: "failed"; line: string };

function refusalLine(err: unknown): string {
  const code = err instanceof EdgeError ? err.code : null;
  return (code && CARD_REFUSAL[code]) || CARD_REFUSAL.setup_failed;
}

const LOOK: PaymentSheet.AppearanceParams = {
  // Android reads a font file by its resource name; it keeps the system font.
  ...(Platform.OS === "ios" ? { font: { family: "Inter-Regular" } } : {}),
  colors: {
    primary: colors.ink,
    background: colors.paper,
    componentBackground: colors.paper,
    componentBorder: colors.border,
    componentDivider: colors.border,
    primaryText: colors.ink,
    secondaryText: colors.muted,
    componentText: colors.ink,
    placeholderText: colors.muted,
    icon: colors.ink,
    error: colors.danger,
  },
  shapes: { borderRadius: radius.xl, borderWidth: 1 },
  primaryButton: {
    colors: { background: colors.ink, text: colors.onInk, border: colors.ink },
    shapes: { borderRadius: buttonHeight.main / 2, borderWidth: 0, height: buttonHeight.main },
  },
};

type Props = { onSaved: (paymentMethodId: string) => void; onClose: () => void };

export function AddCardScreen({ onSaved, onClose }: Props) {
  const t = useT();
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  // The sheet outlives renders: the effect reads the latest of these.
  const latest = useRef({ t, onSaved, onClose });
  useEffect(() => {
    latest.current = { t, onSaved, onClose };
  });

  useEffect(() => {
    let cancelled = false;
    const fail = (line: string) => {
      if (!cancelled) setPhase({ kind: "failed", line });
    };
    void (async () => {
      let secret: string;
      try {
        const setup = await startCardSetup();
        if (cancelled) return;
        secret = setup.clientSecret;
        await startStripe({ publishableKey: setup.publishableKey });
        const { error } = await initPaymentSheet({
          setupIntentClientSecret: secret,
          merchantDisplayName: "Mesita",
          returnURL: stripeReturnUrl(),
          primaryButtonLabel: latest.current.t("me.methods.saveCard"),
          // A card only: no postal code, no Link, no wallet (they save no card).
          billingDetailsCollectionConfiguration: { address: PaymentSheet.AddressCollectionMode.NEVER },
          link: { display: PaymentSheet.LinkDisplay.NEVER },
          style: "alwaysLight",
          appearance: LOOK,
        });
        if (error) return fail(CARD_REFUSAL.setup_failed);
        if (cancelled) return;
      } catch (err) {
        return fail(refusalLine(err));
      }
      setPhase({ kind: "open" });
      try {
        const { error } = await presentPaymentSheet();
        if (cancelled) return;
        if (error?.code === PaymentSheetError.Canceled) return latest.current.onClose();
        if (error) return fail("me.methods.saveFailed");
        // Me's list, and Pay's (Pay Bill, a bid, Method) with it (MESITA-6785).
        await Promise.all([["cards"], ["pay-method"], ["pay-card"]].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
        const { setupIntent } = await retrieveSetupIntent(secret);
        const id = setupIntent?.paymentMethod?.id ?? setupIntent?.paymentMethodId ?? null;
        if (cancelled) return;
        // Saved all the same without its id: the list already shows it.
        if (id) latest.current.onSaved(id);
        else latest.current.onClose();
      } catch {
        fail("me.methods.saveFailed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, queryClient]);

  if (phase.kind === "failed") {
    return (
      <Window title={t("settings.label.addCard")} label={t("settings.label.addCard")} onClose={onClose}>
        <View style={styles.failed} accessibilityLiveRegion="polite">
          <Text style={styles.center}>{t(phase.line, { max: MAX_SAVED_CARDS })}</Text>
          <Button
            label={t("settings.label.retry")}
            pill
            onPress={() => {
              setPhase({ kind: "loading" });
              setAttempt((n) => n + 1);
            }}
          />
        </View>
      </Window>
    );
  }
  // Stripe's sheet dims the page itself once it is up.
  return <View style={[styles.wait, phase.kind === "loading" && styles.dim]}>{phase.kind === "loading" ? <Spinner size="lg" onInk /> : null}</View>;
}

const styles = StyleSheet.create({
  wait: { flex: 1, alignItems: "center", justifyContent: "center" },
  dim: { backgroundColor: colors.dim },
  failed: { gap: space.lg, padding: space.xl },
  center: { textAlign: "center" },
});
