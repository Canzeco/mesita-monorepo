import { useT } from "@/lib/i18n/useT";
import { report } from "@/lib/report";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { DS } from "@/generated/design-system";
import { Text } from "@/components/text";
import { buttonHeight, colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { CountryChip } from "../components/country-chip";
import { CoverNote, ActionButton, OutlineButton } from "../components/cover-controls";
import { CoverPage } from "../components/cover-page";
import { countryOf, type CountryCode } from "../countries";
import { authMessage, phoneOf } from "../model";
import { sendCode, signInWithApple, signInWithGoogle, type ProviderOutcome } from "../session";
import { useLastSignWay, useSignHeadline } from "../sign-headline";
import { useSession } from "../store";

const TERMS = "signIn.terms";

type Props = { onSent: (phone: string) => void };

// APPLE · GOOGLE · PHONE (MESITA-5405, Pato 2026-12-01: "add apple and
// google to the iphone app too"; the deleted web guest app's SignOptions, MESITA-5404). The
// first step is the ways in, stacked: Apple (iOS only) and Google as
// outlined pills, phone in green. Phone swaps them in place for the number
// field, with "Other ways" to come back; Apple and Google open the system's
// sheet and sign in from there. Signing in closes this task: the root
// layout's guard drops the route.
export function PhoneScreen({ onSent }: Props) {
  const t = useT();
  const { notice } = useSession();
  const [way, setWay] = useState<"choose" | "phone">("choose");
  const [leaving, setLeaving] = useState<"apple" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = useLastSignWay();
  const words = useSignHeadline();

  const viaProvider = async (provider: "apple" | "google") => {
    setError(null);
    setLeaving(provider);
    const start = provider === "apple" ? signInWithApple : signInWithGoogle;
    const outcome: ProviderOutcome = await start().catch(
      (err: Error) => err,
    );
    setLeaving(null);
    if (outcome instanceof Error) {
      // Every failure is logged with its provider: the generic line alone
      // hid the cause (MESITA-6312).
      report(outcome, { name: `signin_${provider}` });
      setError(providerMessage(outcome, t));
    }
  };

  if (way === "phone") {
    return <PhoneStep onSent={onSent} onOtherWays={() => setWay("choose")} words={words} />;
  }

  return (
    <CoverPage footer={t(TERMS)} headline={words?.headline} line={words?.line}>
      {notice ? <CoverNote>{notice}</CoverNote> : null}
      {error ? <CoverNote error>{error}</CoverNote> : null}
      {Platform.OS === "ios" ? (
        <OutlineButton
          label={t("signIn.label.continueWithApple")}
          icon="apple"
          busy={leaving === "apple"}
          disabled={leaving !== null}
          onPress={() => void viaProvider("apple")}
          testID="continue-apple"
          lastUsed={last === "apple"}
        />
      ) : null}
      <OutlineButton
        label={t("signIn.label.continueWithGoogle")}
        icon="google"
        busy={leaving === "google"}
        disabled={leaving !== null}
        onPress={() => void viaProvider("google")}
        testID="continue-google"
        lastUsed={last === "google"}
      />
      <ActionButton
        label={t("signIn.label.continueWithPhone")}
        disabled={leaving !== null}
        onPress={() => setWay("phone")}
        testID="continue-phone"
        lastUsed={last === "phone"}
      />
    </CoverPage>
  );
}

/** Why Apple or Google did not sign in (MESITA-6312). Supabase's own
 *  refusals keep their lines; Apple's ERR_REQUEST_UNKNOWN is iOS with no
 *  Apple ID signed in (every fresh simulator); anything else on the phone is
 *  the web's "didn't finish". */
function providerMessage(err: Error & { code?: string; status?: number }, t: ReturnType<typeof useT>): string {
  if (err.name.startsWith("Auth") || typeof err.status === "number") return authMessage(err);
  if (err.code === "ERR_REQUEST_UNKNOWN") return t("signIn.appleNoAccount");
  return t("signIn.providerUnfinished");
}

function PhoneStep({
  onSent,
  onOtherWays,
  words,
}: Props & { onOtherWays: () => void; words: { headline: string; line: string } | null }) {
  const t = useT();
  const { notice } = useSession();
  const [code, setCode] = useState<CountryCode>("MX");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const country = countryOf(code);

  const send = async () => {
    const parsed = phoneOf(country, typed);
    if ("error" in parsed) return setError(parsed.error);
    const number = parsed.e164;
    setError(null);
    setBusy(true);
    const refused = await sendCode(number).catch((err: Error) => err);
    setBusy(false);
    if (refused) setError(authMessage(refused));
    else onSent(number);
  };

  return (
    <CoverPage footer={t(TERMS)} headline={words?.headline} line={words?.line}>
      {notice ? <CoverNote>{notice}</CoverNote> : null}
      {/* A visible label, as the web (MESITA-5298), 8pt over its field. */}
      <View style={styles.labelled}>
        <Text role="label" style={styles.label}>{t("signIn.phoneLabel")}</Text>
        <View style={styles.field}>
          <CountryChip code={code} onChange={setCode} />
          <TextInput
            accessibilityLabel={t("signIn.phoneLabel")}
            value={typed}
            onChangeText={setTyped}
            placeholder="55 1234 5678"
            placeholderTextColor={colors.inkRing}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            maxFontSizeMultiplier={maxFontSizeMultiplier}
            testID="phone"
            style={styles.input}
          />
        </View>
      </View>
      {error ? <CoverNote error>{error}</CoverNote> : null}
      <ActionButton label={t("signIn.label.textMeTheCode")} busy={busy} onPress={() => void send()} testID="send-code" />
      <Pressable accessibilityRole="button" onPress={onOtherWays} style={styles.other}>
        <Icon strokeWidth={2.25} name="arrow-left" size={12} color={colors.onPhotoSoft} />
        <Text role="label" tone="onPhotoSoft">
          {t("signIn.label.otherWays")}
        </Text>
      </Pressable>
    </CoverPage>
  );
}

const styles = StyleSheet.create({
  // A white capsule as tall as the buttons under it (50pt, MESITA-7616),
  // no line by the code (MESITA-5298).
  labelled: { gap: space.sm },
  field: { height: buttonHeight.main, flexDirection: "row", overflow: "hidden", borderRadius: radius.full, backgroundColor: colors.paper },
  input: { letterSpacing: 0, ...type.body, lineHeight: undefined, flex: 1, paddingHorizontal: space.md, color: colors.ink },
  label: { color: colors.onPhotoSoft },
  other: { minHeight: DS.space.sizeRow, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.xs },
});
