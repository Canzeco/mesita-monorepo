import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { REPORT_REASONS, reportPerson, type ReportReason } from "../api";
import { useT } from "@/lib/i18n/useT";

/** The server's cap on a report note (consumer-person-report). */
const NOTE_MAX = 500;

export function ReportPersonScreen({
  event,
  onSent,
}: {
  event: { placeId: string; kind: string; at: string };
  onSent: () => void;
}) {
  const t = useT();
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const send = async () => {
    if (busy) return;
    setError(null);
    if (reason === "other" && note.trim().length === 0) {
      setError("home.social.reportNeedNote");
      return;
    }
    setBusy(true);
    try {
      await reportPerson(event, reason, note);
      setSent(true);
    } catch {
      setError("home.social.reportFailed");
      setBusy(false);
    }
  };
  if (sent) {
    return (
      <ScrollView style={styles.fill} contentContainerStyle={styles.page} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <Text role="body">{t("place.report.thanks")}</Text>
        <Button label={t("app.label.done")} onPress={onSent} />
      </ScrollView>
    );
  }
  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
      {REPORT_REASONS.map((row) => (
        <Pressable key={row.key} accessibilityRole="radio" accessibilityState={{ checked: reason === row.key }} onPress={() => setReason(row.key)} style={styles.row}>
          <Text role="body" style={styles.grow}>{row.label}</Text>
          <View style={[styles.radio, reason === row.key && styles.radioOn]}>
            {reason === row.key ? <Icon name="check" size={14} strokeWidth={3} color={colors.onInk} /> : null}
          </View>
        </Pressable>
      ))}
      <TextInput
        value={note}
        onChangeText={setNote}
        placeholder={reason === "other" ? t("home.social.reportNeedNote") : t("home.social.reportNote")}
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        maxLength={NOTE_MAX}
        style={styles.field}
        multiline
      />
      {error ? <Text role="small" tone="danger">{t(error)}</Text> : null}
      <Button label={t("social.label.send")} onPress={() => void send()} busy={busy} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: space.lg, gap: space.sm },
  fill: { flex: 1, backgroundColor: colors.paper },
  grow: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52 },
  radio: { width: 24, height: 24, borderRadius: radius.full, borderWidth: 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" },
  radioOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  field: { letterSpacing: 0,
    minHeight: 80,
    padding: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    textAlignVertical: "top",
    backgroundColor: colors.paper,
    color: colors.ink,
    ...type.body,
  },
});
