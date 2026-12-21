import { StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { useLocale, useT } from "@/lib/i18n/useT";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import type { PartnerCode } from "../partner-code";

/** The partner code field (the web's PartnerCodeField): the label, the
 *  input in capitals, one status line. Shown only while codes are on. The
 *  place's saved code (MESITA-6554) starts in it, its line adding "Saved for
 *  this place". */
export function PartnerCodeField({ state, disabled = false }: { state: PartnerCode; disabled?: boolean }) {
  const t = useT();
  const lang = useLocale().slice(0, 2);
  if (!state.on) return null;
  const answer = state.answer;
  const refused = answer && answer.status !== "ok" && answer.status !== "error" ? answer : null;
  const line = state.checking
    ? t("upgrade.partnerCode.checking")
    : answer?.status === "ok"
      ? `${t("upgrade.partnerCode.off", { pct: answer.discountPercent })}${state.fromSaved ? ` · ${t("upgrade.partnerCode.saved")}` : ""}`
      : refused
        ? ((lang === "en" || lang === "es" ? refused.message?.[lang] : undefined) ?? t(`upgrade.partnerCode.refused.${refused.status}`))
        : answer?.status === "error"
          ? t("upgrade.partnerCode.failed")
          : state.savedCleared
            ? t("upgrade.partnerCode.savedCleared")
            : null;
  const bad = refused !== null || answer?.status === "error";
  return (
    <View style={styles.box} testID="partner-code">
      <Text role="label">{t("upgrade.partnerCode.label")}</Text>
      <TextInput
        value={state.text}
        onChangeText={state.setText}
        onBlur={state.checkNow}
        onSubmitEditing={state.checkNow}
        editable={!disabled}
        autoCapitalize="characters"
        autoCorrect={false}
        autoComplete="off"
        returnKeyType="done"
        accessibilityLabel={t("upgrade.partnerCode.label")}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        style={[styles.field, bad && styles.fieldBad]}
      />
      {line ? (
        <View style={styles.status} accessibilityLiveRegion="polite">
          {state.checking ? <Spinner /> : answer?.status === "ok" ? <Icon name="check" size={14} strokeWidth={2.25} /> : null}
          <Text role="caption" tone={bad ? "danger" : answer?.status === "ok" ? "ink" : "muted"}>{line}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignSelf: "stretch", gap: space.sm },
  field: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
    color: colors.ink,
    letterSpacing: 1,
    ...type.strong,
    lineHeight: undefined,
  },
  fieldBad: { borderColor: colors.danger },
  status: { flexDirection: "row", alignItems: "center", gap: space.xs },
});
