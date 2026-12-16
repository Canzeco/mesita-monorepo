import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { ErrorState } from "@/components/error-state";
import { Field, FieldError } from "@/components/field";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useErrorCopy } from "@/lib/error-copy";
import { guestTag } from "@/lib/i18n/date-tag";
import { useT } from "@/lib/i18n/useT";
import { colors, radius, space } from "@/theme";

import { guarantorRefusal, readGuarantorLink, signAsGuarantor, type GuarantorLink } from "../guarantor";

/** THE GUARANTOR SIGNS (MESITA-7125), from mesita://guarantor/<key>: who
 *  asks, what it means, the whole text, the full legal name, one button. A
 *  signed-out person signs in first and lands here again. */
export function GuarantorScreen({ linkKey }: { linkKey: string }) {
  const t = useT();
  const read = useQuery({ queryKey: ["guarantor-link", linkKey], queryFn: ({ signal }) => readGuarantorLink(linkKey, signal) });
  const copy = useErrorCopy(read.error);
  if (read.isPending) return <Skeleton style={styles.fill} />;
  if (read.isError) {
    const gone = ["gone", "bad_request"].includes(guarantorRefusal(read.error));
    return gone ? (
      <View style={[styles.fill, styles.page]}>
        <Text role="body">{t("me.guarantor.gone")}</Text>
      </View>
    ) : (
      <ErrorState title={t("me.guarantor.openFailed")} message={copy.message} offline={copy.offline} requestId={copy.requestId} onRetry={() => void read.refetch()} />
    );
  }
  return <GuarantorView link={read.data} onSign={(legalName, email) => signAsGuarantor(linkKey, { legalName, email, termsVersion: read.data.terms_version })} reread={() => void read.refetch()} />;
}

export function GuarantorView({ link, onSign, reread }: { link: GuarantorLink; onSign: (legalName: string, email: string) => Promise<void>; reread: () => void }) {
  const t = useT();
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<{ code: string; message: string } | null>(null);
  const signed = link.state === "signed";

  const sign = () => {
    setBusy(true);
    setRefused(null);
    onSign(name, email)
      .then(reread)
      .catch((err: unknown) => {
        const code = guarantorRefusal(err);
        // A lost answer may have signed, and these four mean the link moved:
        // the server's own read says where it stands.
        if (["network", "timeout", "gone", "already_signed", "terms_changed"].includes(code)) reread();
        setRefused({ code, message: code === "needs_phone" ? t("me.guarantor.needsPhone") : code === "gone" ? t("me.guarantor.gone") : t("me.guarantor.failed") });
      })
      .finally(() => setBusy(false));
  };

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Text role="title">
        {signed
          ? t("me.guarantor.signed", { date: link.signed_at ? new Date(link.signed_at).toLocaleDateString(guestTag(), { dateStyle: "long" }) : "" })
          : t(link.asked_by ? "me.guarantor.asksBy" : "me.guarantor.asks", { name: link.asked_by, place: link.place_name })}
      </Text>
      <Text role="body">{signed ? t("me.guarantor.kept") : t("me.guarantor.means", { place: link.place_name })}</Text>
      <View style={styles.paper}>
        <Text role="small">{link.text}</Text>
      </View>
      {signed ? null : (
        <>
          <Field
            label={t("me.guarantor.name")}
            placeholder={t("me.guarantor.nameHint")}
            value={name}
            onChangeText={setName}
            maxLength={120}
            autoCapitalize="words"
            autoComplete="name"
            textContentType="name"
            error={refused?.code === "bad_name" ? t("me.guarantor.nameHint") : null}
          />
          <Field label={t("me.guarantor.email")} value={email} onChangeText={setEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" error={refused?.code === "bad_email" ? t("me.guarantor.badEmail") : null} />
          <Text role="small" tone="muted">
            {t("me.guarantor.record")}
          </Text>
          {refused && refused.code !== "bad_name" && refused.code !== "bad_email" ? <FieldError>{refused.message}</FieldError> : null}
          {refused?.code === "needs_phone" ? <Button kind="secondary" label="Verify phone" onPress={() => router.push("/me/phone")} /> : null}
          <Button label="Agree and sign" busy={busy} disabled={name.trim().length < 5 || !name.trim().includes(" ")} onPress={sign} />
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.page },
  page: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl },
  paper: { padding: space.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.xl, backgroundColor: colors.paper },
});
