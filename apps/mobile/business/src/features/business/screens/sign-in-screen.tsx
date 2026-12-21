import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/button";
import { Field } from "@/components/field";
import { FormScroll } from "@/components/form-scroll";
import { PaletteProvider } from "@/components/palette";
import { Text } from "@/components/text";
import { sendBusinessEmailCode, signInAsBusiness, verifyBusinessEmailCode } from "@/features/auth";
import { openOtherApp } from "@/lib/other-app";
import { report } from "@/lib/report";
import { bandColors, businessColors as colors, space } from "@/theme";

import { EMAIL_CODE_LENGTH, emailOf } from "../access/door";
import { useBusinessT } from "../access/words";

/** SIGN IN (docs/mobile-app/two-apps.md, MESITA-6832, MESITA-7582): the web
 *  console's two ways in (docs/business-app/README.md), Google or a code
 *  Auth emails, in the web's words (signin.*), landing on the Business
 *  frame. The wine band carries the name; the paper under it the ways in,
 *  and a line for a guest who opened the wrong app. Signed out there are no
 *  flags, so the words are English, as on the web. */
export function SignInScreen() {
  const insets = useSafeAreaInsets();
  const t = useBusinessT(false);
  const [busy, setBusy] = useState<"google" | "email" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState("");

  const google = async () => {
    setBusy("google");
    setError(null);
    const outcome = await signInAsBusiness().catch((err: Error) => err);
    setBusy(null);
    if (outcome instanceof Error) {
      report(outcome, { name: "signin_business" });
      setError(t("signin.errorOauthFailed"));
    }
    // Signed in: the layout's guard opens the frame.
  };

  const send = async (to: string) => {
    setBusy("email");
    setError(null);
    const refused = await sendBusinessEmailCode(to).catch((err: Error) => err);
    setBusy(null);
    if (refused) {
      // Supabase's own words go to the report, never to the owner (the web's).
      report(refused, { name: "signin_business_email_send" });
      setError(t((refused as { status?: number }).status === 429 ? "signin.email.tooMany" : "signin.email.sendFailed"));
      return;
    }
    setSentTo(to);
    setCode("");
  };

  const onEmail = () => {
    const to = emailOf(email);
    if (!to) return setError(t("signin.email.badEmail"));
    void send(to);
  };

  const onCode = async () => {
    if (!sentTo) return;
    if (code.length !== EMAIL_CODE_LENGTH) return setError(t("signin.email.badCode"));
    setBusy("email");
    setError(null);
    const refused = await verifyBusinessEmailCode(sentTo, code).catch((err: Error) => err);
    setBusy(null);
    if (refused) {
      report(refused, { name: "signin_business_email_verify" });
      setError(t("signin.email.wrongCode"));
    }
    // Signed in: the layout's guard opens the frame.
  };

  const said = error ? (
    <Text role="small" tone="danger" accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.content} bounces={false}>
      <PaletteProvider value={bandColors}>
        <View style={[styles.band, { paddingTop: insets.top + space.xxl }]}>
          <Text role="wordmark">Mesita Business</Text>
          <Text role="body" tone="muted">
            {t("signin.promiseLine")}
          </Text>
        </View>
      </PaletteProvider>
      <View style={[styles.body, { paddingBottom: insets.bottom + space.xl }]}>
        <Text role="body" tone="muted">
          {t("signin.line")}
        </Text>
        {sentTo === null ? (
          <>
            <Button
              testID="continue-google"
              label={t("signin.label.signInWithGoogle")}
              icon="google"
              busy={busy === "google"}
              disabled={busy !== null}
              onPress={() => void google()}
            />
            <Text role="small" tone="muted" style={styles.or}>
              {t("signin.or")}
            </Text>
            <Field
              label={t("signin.email.label")}
              value={email}
              onChangeText={setEmail}
              placeholder={t("signin.email.placeholder")}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="send"
              onSubmitEditing={onEmail}
              testID="email"
            />
            {said}
            <Button testID="email-send" label={t("signin.email.send")} kind="secondary" busy={busy === "email"} disabled={busy !== null} onPress={onEmail} />
          </>
        ) : (
          <>
            <Text role="body">{t("signin.email.sent", { email: sentTo })}</Text>
            <Field
              label={t("signin.email.codeLabel")}
              value={code}
              onChangeText={(typed) => setCode(typed.replace(/\D/g, "").slice(0, EMAIL_CODE_LENGTH))}
              placeholder={t("signin.email.codePlaceholder")}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={EMAIL_CODE_LENGTH}
              returnKeyType="done"
              onSubmitEditing={() => void onCode()}
              autoFocus
              testID="email-code"
            />
            {said}
            <Button testID="email-verify" label={t("signin.email.verify")} busy={busy === "email"} disabled={busy !== null} onPress={() => void onCode()} />
            <Button label={t("signin.email.resend")} kind="quiet" disabled={busy !== null} onPress={() => void send(sentTo)} />
            <Button
              label={t("signin.email.otherEmail")}
              kind="quiet"
              disabled={busy !== null}
              onPress={() => {
                setSentTo(null);
                setError(null);
              }}
            />
          </>
        )}
        <Button label="Looking for places? Open Mesita" kind="quiet" onPress={() => void openOtherApp("/", "https://mesita.ai")} />
      </View>
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { flexGrow: 1 },
  band: { backgroundColor: colors.business, paddingHorizontal: space.xl, paddingBottom: space.xxl, gap: space.md },
  body: { flex: 1, paddingHorizontal: space.xl, paddingTop: space.xl, gap: space.lg },
  or: { textAlign: "center" },
});
