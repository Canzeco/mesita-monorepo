import { useEffect, useRef, useState } from "react";
import { useT } from "@/lib/i18n/useT";
import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { Icon } from "@/components/icon";
import { DS } from "@/generated/design-system";
import { Text } from "@/components/text";
import { buttonHeight, colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";

import { CoverNote, ActionButton } from "../components/cover-controls";
import { CoverPage } from "../components/cover-page";
import { authMessage, CODE_LENGTH, RESEND_SECONDS } from "../model";
import { sendCode, verifyCode } from "../session";
import { useSignHeadline } from "../sign-headline";

type Props = { phone: string; onWrongNumber: () => void };

export function CodeScreen({ phone, onWrongNumber }: Props) {
  const t = useT();
  const words = useSignHeadline();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(RESEND_SECONDS);
  const [sending, setSending] = useState(false);
  // Read synchronously: two taps inside one frame both see the old state.
  const inFlight = useRef(false);
  // The same for the check: the system's code autofill can fire the change
  // handler more than once, and each six-digit change checks (MESITA-6318).
  const checking = useRef(false);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  // Signing in closes this task: the root layout's guard drops the route.
  const verify = async (token: string) => {
    if (checking.current) return;
    checking.current = true;
    setError(null);
    setBusy(true);
    const refused = await verifyCode(phone, token).catch((err: Error) => err);
    checking.current = false;
    setBusy(false);
    if (refused) setError(authMessage(refused));
  };

  // One text per tap (MESITA-5987): every send is paid for, so the button
  // is off from the tap until Auth answers, and the wait starts at once.
  // A refusal gives the button back.
  const resend = async () => {
    if (inFlight.current || wait > 0) return;
    inFlight.current = true;
    setError(null);
    setSending(true);
    setWait(RESEND_SECONDS);
    const refused = await sendCode(phone).catch((err: Error) => err);
    inFlight.current = false;
    setSending(false);
    if (refused) {
      setWait(0);
      return setError(authMessage(refused));
    }
    setCode("");
  };

  return (
    <CoverPage headline={words?.headline} line={words?.line}>
      <View style={styles.top}>
        <Pressable accessibilityRole="button" accessibilityLabel={t("signIn.label.changeNumber")} onPress={onWrongNumber} style={styles.back}>
          <Icon strokeWidth={2.25} name="arrow-left" size={12} color={colors.onPhotoSoft} />
          <Text role="label" tone="onPhotoSoft">
            {t("signIn.label.changeNumber")}
          </Text>
        </Pressable>
        <Text role="small" tone="onPhotoSoft">
          {phone}
        </Text>
      </View>
      <View style={styles.field}>
        <Text role="label" tone="onPhotoSoft">
          {t("signIn.label.digitCode", { digits: CODE_LENGTH })}
        </Text>
        <TextInput
          accessibilityLabel={t("signIn.label.digitCode", { digits: CODE_LENGTH })}
          value={code}
          onChangeText={(typed) => {
            const digits = typed.replace(/\D/g, "").slice(0, CODE_LENGTH);
            setCode(digits);
            if (digits.length === CODE_LENGTH) void verify(digits);
          }}
          placeholder="123456"
          placeholderTextColor={colors.inkRing}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          autoFocus
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          testID="code"
          style={styles.input}
        />
      </View>
      <CoverNote>{t("signIn.sent", { digits: CODE_LENGTH })}</CoverNote>
      {error ? <CoverNote error>{error}</CoverNote> : null}
      <ActionButton
        label={t("signIn.label.verify")}
        busy={busy}
        disabled={code.length !== CODE_LENGTH}
        onPress={() => void verify(code)}
        testID="verify-code"
      />
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: wait > 0 || sending }}
        disabled={wait > 0 || sending}
        onPress={() => void resend()}
        style={styles.resend}
      >
        <Text role="label" tone={wait > 0 ? "onPhotoFaint" : "onPhotoSoft"}>
          {wait > 0 ? t("signIn.resendIn", { seconds: wait }) : t("signIn.resend")}
        </Text>
      </Pressable>
    </CoverPage>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  back: { minHeight: DS.space.sizeRow, flexDirection: "row", alignItems: "center", gap: space.xs },
  field: { gap: space.sm },
  // The phone field's white capsule, 50pt as the buttons (MESITA-7616).
  input: { ...type.code, lineHeight: undefined, height: buttonHeight.main, color: colors.ink, textAlign: "center", borderRadius: radius.full, backgroundColor: colors.paper },
  resend: { minHeight: DS.space.sizeRow, alignItems: "center", justifyContent: "center" },
});
