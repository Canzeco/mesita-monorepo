import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { PaletteProvider } from "@/components/palette";
import { Text } from "@/components/text";
import { signInAsBusiness } from "@/features/auth";
import { openOtherApp } from "@/lib/other-app";
import { report } from "@/lib/report";
import { bandColors, businessColors as colors, space } from "@/theme";

/** SIGN IN (docs/mobile-app/two-apps.md, MESITA-6832): Mesita Business's
 *  one way in is Google, the web console's (docs/business-app/README.md),
 *  landing on the Business frame. The wine band carries the name; the paper
 *  under it the button, and a line for a guest who opened the wrong app. */
export function SignInScreen() {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const signIn = async () => {
    setBusy(true);
    setFailed(false);
    const outcome = await signInAsBusiness().catch((err: Error) => err);
    setBusy(false);
    if (outcome instanceof Error) {
      report(outcome, { name: "signin_business" });
      setFailed(true);
    }
    // Signed in: the layout's guard opens the frame.
  };
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} bounces={false}>
      <PaletteProvider value={bandColors}>
        <View style={[styles.band, { paddingTop: insets.top + space.xxl }]}>
          <Text role="wordmark">Mesita Business</Text>
          <Text role="body" tone="muted">
            Run your place: bids, guests, vouchers, payouts and your profile on Mesita.
          </Text>
        </View>
      </PaletteProvider>
      <View style={[styles.body, { paddingBottom: insets.bottom + space.xl }]}>
        <Text role="body" tone="muted">
          Sign in with the Google account you run your place with.
        </Text>
        {failed ? (
          <Text role="small" tone="danger" accessibilityLiveRegion="polite">
            Couldn&apos;t sign in with Google. Try again.
          </Text>
        ) : null}
        <Button testID="continue-google" label="Continue with Google" icon="google" busy={busy} disabled={busy} onPress={() => void signIn()} />
        <Button label="Looking for places? Open Mesita" kind="quiet" onPress={() => void openOtherApp("/", "https://mesita.ai")} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { flexGrow: 1 },
  band: { backgroundColor: colors.business, paddingHorizontal: space.xl, paddingBottom: space.xxl, gap: space.md },
  body: { flex: 1, paddingHorizontal: space.xl, paddingTop: space.xl, gap: space.lg },
});
