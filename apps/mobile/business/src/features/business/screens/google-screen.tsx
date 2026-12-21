import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { businessColors as colors, radius, space } from "@/theme";

import { linkGoogle } from "../access/google";

/** Business signs in with Google or an email code (docs/mobile-app/business-side.md,
 *  MESITA-3105, MESITA-7582): an account signed in with Apple or a phone
 *  links Google here, and stays one account. If that Google account is
 *  already another Mesita user's, it can sign in with that one instead; an
 *  email code is the sign-in screen's, after signing out. */
export function GoogleScreen({ onSignInInstead, onSignOut }: { onSignInInstead: () => void; onSignOut: () => void }) {
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<"taken" | "failed" | null>(null);
  const link = async () => {
    setBusy(true);
    setSaid(null);
    const outcome = await linkGoogle();
    setBusy(false);
    if (outcome === "taken") setSaid("taken");
    else if (outcome instanceof Error) setSaid("failed");
    // Linked: the frame sees Google on the account and opens Business.
  };
  return (
    <ScrollView style={styles.page} contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.xl }]}>
      <View style={styles.chip}>
        <Icon name="google" size={28} />
      </View>
      <Text role="title" accessibilityRole="header">
        Business needs a Google account
      </Text>
      <Text role="body" tone="muted">
        Mesita Business signs in with Google or an email code. Link the Google account you run your place with to this account: you keep one account for Mesita and Mesita Business.
      </Text>
      {said === "taken" ? (
        <View style={styles.note}>
          <Text role="body">That Google account already belongs to another Mesita account.</Text>
          <Button label="Sign in with that account instead" kind="secondary" onPress={onSignInInstead} />
        </View>
      ) : null}
      {said === "failed" ? (
        <Text role="small" tone="danger">
          Couldn&apos;t link Google. Try again.
        </Text>
      ) : null}
      <Button testID="link-google" label="Continue with Google" busy={busy} disabled={busy} onPress={() => void link()} />
      <Button label="Sign out" kind="quiet" icon="log-out" onPress={onSignOut} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { paddingHorizontal: space.xl, gap: space.lg },
  chip: { width: 56, height: 56, borderRadius: radius["2xl"], backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  note: { gap: space.md, padding: space.lg, borderRadius: radius.xl, backgroundColor: colors.fill },
});
