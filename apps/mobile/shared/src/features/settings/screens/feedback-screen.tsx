import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { TextArea } from "@/components/text-area";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, space } from "@/theme";

import { REPORT_NOTE_MAX, sendReport, type CreditsTicket } from "../reports";

/** FEEDBACK, MESITA'S NINTH ME CELL (Pato, MESITA-7145): words, Send, done.
 *  Opened from a visit or a voucher it says instead that the place did not
 *  take the guest's credits, and the words are optional. The button sits
 *  right under the field, so the keyboard never covers it. */
export function FeedbackScreen({ ticket = null, onDone }: { ticket?: CreditsTicket | null; onDone: () => void }) {
  const t = useT();
  const [note, setNote] = useState("");
  const send = useMutation({ mutationFn: () => sendReport(note, ticket) });
  const failure = useErrorCopy(send.error);
  if (send.isSuccess) {
    return (
      <View style={[styles.page, styles.sent]} accessibilityLiveRegion="polite">
        <Icon name="check" size={40} strokeWidth={2.5} color={colors.placeGreen} />
        <Text role="title" style={styles.center}>{t("me.feedback.sent")}</Text>
        <Button label={t("pay.bill.done")} pill onPress={onDone} />
      </View>
    );
  }
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.content} keyboardDismissMode="on-drag">
      {ticket ? <Text role="title">{t("me.feedback.creditsTitle")}</Text> : null}
      <Text role="body" tone="muted">{t(ticket ? "me.feedback.creditsLine" : "me.feedback.line")}</Text>
      <TextArea
        bare
        label={t("settings.label.feedback")}
        value={note}
        onChange={setNote}
        max={REPORT_NOTE_MAX}
        rows={5}
        placeholder={t(ticket ? "me.feedback.creditsPlaceholder" : "me.feedback.placeholder")}
        disabled={send.isPending}
      />
      {send.isError ? (
        <Text role="small" tone="danger" accessibilityLiveRegion="polite">
          {failure.offline ? t("pay.checkConnection") : failure.message}
        </Text>
      ) : null}
      <Button label={t("me.feedback.send")} pill busy={send.isPending} disabled={!ticket && !note.trim()} onPress={() => send.mutate()} testID="send-feedback" />
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg },
  sent: { alignItems: "center", justifyContent: "center", gap: space.lg, padding: space.xl },
  center: { textAlign: "center" },
});
