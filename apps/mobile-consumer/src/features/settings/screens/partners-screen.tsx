import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon } from "@/components/icon";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";
import { openExternal } from "@/lib/open-external";

import { PARTNERS_URL, usePartnerStanding } from "../partners";

const STEPS = ["stepStripe", "stepCode", "stepShare"] as const;

/** Me › Partners (Genesis I4, MESITA-5790), the web's PartnersPage: the
 *  deal (the place pays 10% less with the partner's code, the partner earns
 *  30% of what it pays), three steps, a live code with Copy, and one button
 *  that opens partners.mesita.ai in the browser. */
export function PartnersScreen() {
  const t = useT();
  const query = usePartnerStanding(true);
  const copy = useErrorCopy(query.error);
  const [copied, setCopied] = useState(false);

  if (query.isPending) return <Skeleton style={styles.fill} />;
  if (query.isError) {
    return (
      <ErrorState
        title={t("mePartners.errorTitle")}
        message={copy.message}
        offline={copy.offline}
        requestId={copy.requestId}
        onRetry={() => void query.refetch()}
      />
    );
  }
  const standing = query.data;
  if (!standing.on) {
    return (
      <View style={[styles.page, styles.off]}>
        <Text role="strong">{t("mePartners.offTitle")}</Text>
        <Text role="small" tone="muted">{t("mePartners.offLine")}</Text>
      </View>
    );
  }
  const code = standing.code;
  const copyCode = () => {
    if (!code) return;
    void Clipboard.setStringAsync(code).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      },
      () => undefined,
    );
  };

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text role="heading">{t("mePartners.headline")}</Text>
        <Text role="small" tone="muted">{t("mePartners.deal")}</Text>
        <View style={styles.numbers}>
          <View style={styles.number} testID="partners-discount">
            <Text role="caption" tone="muted">{t("mePartners.placeGets")}</Text>
            <Text role="title">10%</Text>
          </View>
          <View style={styles.number} testID="partners-commission">
            <Text role="caption" tone="muted">{t("mePartners.youEarn")}</Text>
            <Text role="title">30%</Text>
          </View>
        </View>
      </View>

      {code ? (
        <View style={styles.card}>
          <Text role="caption" tone="muted">{t("mePartners.yourCode")}</Text>
          <View style={styles.codeRow}>
            <Text role="title" numberOfLines={1} style={styles.code} testID="partners-code">{code}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={copied ? t("mePartners.copied") : t("mePartners.copy")}
              onPress={copyCode}
              style={({ pressed }) => [styles.copy, pressed && pressedStyle]}
            >
              <Icon name={copied ? "check" : "copy"} size={16} strokeWidth={2.25} />
              <Text role="label">{copied ? t("mePartners.copied") : t("mePartners.copy")}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text role="label">{t("mePartners.howTitle")}</Text>
        {STEPS.map((step, i) => (
          <View key={step} style={styles.step}>
            <View style={styles.stepMark}>
              <Text role="caption" tone="onInk">{i + 1}</Text>
            </View>
            <Text role="small" style={styles.stepText}>{t(`mePartners.${step}`)}</Text>
          </View>
        ))}
        <Text role="caption" tone="muted">{t("mePartners.fineprint")}</Text>
      </View>

      <Pressable
        accessibilityRole="link"
        testID="partners-open"
        onPress={() => void openExternal(PARTNERS_URL)}
        style={({ pressed }) => [styles.open, pressed && pressedStyle]}
      >
        <Text role="label" tone="onInk">{code ? t("mePartners.openConsole") : t("mePartners.join")}</Text>
        <Icon name="arrow-up-right" size={16} strokeWidth={2.25} color={colors.onInk} />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  page: { flex: 1, backgroundColor: colors.page },
  off: { alignItems: "center", justifyContent: "center", gap: space.sm, padding: space.lg },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xl },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, padding: space.lg, gap: space.sm },
  numbers: { flexDirection: "row", gap: space.sm },
  number: { flex: 1, backgroundColor: colors.fill, borderRadius: radius.lg, padding: space.md, gap: space.xs },
  codeRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  code: { flex: 1, letterSpacing: 1 },
  copy: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.full, borderWidth: 1, borderColor: colors.border },
  step: { flexDirection: "row", alignItems: "flex-start", gap: space.md },
  stepMark: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  stepText: { flex: 1, paddingTop: 2 },
  open: { minHeight: 48, borderRadius: radius["2xl"], backgroundColor: colors.ink, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
});
