import { useState } from "react";
import { useT } from "@/lib/i18n/useT";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { FieldError } from "@/components/field";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, pressedStyle } from "@/theme";
import { openExternal } from "@/lib/open-external";

import { unpaidRefund } from "../api";
import { deleteAccount, signOut } from "../session";

const SUPPORT = "support@mesita.ai";

export function SuspendedScreen() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async (confirmed = false) => {
    setBusy(true);
    setError(null);
    await deleteAccount(confirmed).catch((err: Error) => {
      setBusy(false);
      // MESITA-7124: Mesita still has to pay this guest; they choose again.
      const unpaid = unpaidRefund(err);
      if (unpaid) {
        Alert.alert(t("me.delete.unpaidTitle"), t("me.delete.unpaidBody", { amount: unpaid.amount }), [
          { text: t("app.label.cancel"), style: "cancel" },
          { text: t("signIn.label.delete"), style: "destructive", onPress: () => void remove(true) },
        ]);
        return;
      }
      setError(err.message);
    });
  };

  const ask = () =>
    Alert.alert(t("me.delete.askTitle"), t("app.suspended.deleteBody"), [
      { text: t("app.label.cancel"), style: "cancel" },
      { text: t("signIn.label.delete"), style: "destructive", onPress: () => void remove() },
    ]);

  return (
    <View style={styles.page}>
      <Icon strokeWidth={2.25} name="shield-alert" size={48} color={colors.closed} />
      <Text role="heading" style={styles.center}>
        {t("app.suspended.title")}
      </Text>
      <Text tone="muted" style={styles.words}>
        {t("app.suspended.line")}
      </Text>
      <Pressable
        accessibilityRole="link"
        onPress={() => void openExternal(`mailto:${SUPPORT}`)}
        style={({ pressed }) => [styles.write, pressed && pressedStyle]}
      >
        <Text role="strong" tone="onInk">
          {t("signIn.label.writeToUs")}
        </Text>
      </Pressable>
      <Text role="small" tone="muted">
        {SUPPORT}
      </Text>
      <View style={styles.more}>
        <Button kind="secondary" label={t("signIn.label.signOut")} onPress={() => void signOut()} />
        <Button kind="quiet" label={t("app.label.deleteAccount")} busy={busy} onPress={ask} />
        {error ? <FieldError>{error}</FieldError> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingHorizontal: 24, backgroundColor: colors.paper },
  center: { textAlign: "center" },
  words: { maxWidth: 320, textAlign: "center" },
  write: { minHeight: 48, justifyContent: "center", marginTop: 8, paddingHorizontal: 24, borderRadius: 24, backgroundColor: colors.ink },
  more: { alignSelf: "stretch", marginTop: 24, gap: 8 },
});
