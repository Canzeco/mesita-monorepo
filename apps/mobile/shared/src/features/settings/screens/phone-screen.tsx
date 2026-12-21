import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, TextInput, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { SettingsGroup, SettingsRow } from "@/components/settings-row";
import { Skeleton } from "@/components/skeleton";
import { StatusBox } from "@/components/status-box";
import { Text } from "@/components/text";
import {
  authMessage,
  COUNTRIES,
  CountryChip,
  countryOf,
  RESEND_SECONDS,
  sendPhoneChange,
  phoneOf,
  setMyProfile,
  useMyProfile,
  verifyPhoneChange,
  type CountryCode,
  type Profile,
} from "@/features/auth";
import { savePhone } from "@/features/identity";
import { colors, maxFontSizeMultiplier, radius, space, type } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// ME › PHONE, ITS OWN PAGE (MESITA-5349), the deleted web guest app's PhonePage + PhoneCard +
// PhoneVerify (MESITA-5295/5307/5346). MESITA-6959: a centred hero (the
// phone in a grey circle, the number or "No phone yet", the optional line),
// then Add phone, or one card of rows: Verify (until verified), Change,
// Remove. Optional, and never shown to other guests.

/** A catalog key (MESITA-5833), the web's. */
const LINE = "me.phone.line";
const OTP_LENGTH = 6;

type Mode = "view" | "edit" | "verify";

/** The saved number's country, so Change starts at its dial code: the
 *  longest dial code the number starts with, the first listed on a tie (+1
 *  is the United States). No saved number, or none matches: Mexico. */
function countryFromPhone(phone: string | null): CountryCode {
  if (!phone?.startsWith("+")) return "MX";
  const digits = phone.replace(/\D/g, "");
  let best: CountryCode = "MX";
  let length = 0;
  for (const [code, , dial] of COUNTRIES) {
    if (digits.startsWith(dial) && dial.length > length) {
      best = code;
      length = dial.length;
    }
  }
  return best;
}

export function PhoneScreen() {
  const profile = useMyProfile().data;
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.content}>
      {profile ? (
        <PhoneCard profile={profile} />
      ) : (
        <Hero>
          <Skeleton style={styles.loading} />
        </Hero>
      )}
    </FormScroll>
  );
}

/** The page's centred top: the phone in a grey circle, the title, then the
 *  optional line. */
function Hero({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <View style={styles.hero}>
      <View style={styles.circle}>
        <Icon name="phone" size={32} strokeWidth={2} />
      </View>
      {children}
      <Text role="small" tone="muted" style={styles.center}>{t(LINE)}</Text>
    </View>
  );
}

function PhoneCard({ profile }: { profile: Profile }) {
  const t = useT();
  const phone = profile.phone?.trim() || null;
  const verified = profile.phoneVerified;
  const [mode, setMode] = useState<Mode>("view");
  const [code, setCode] = useState<CountryCode>(() => countryFromPhone(phone));
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const country = countryOf(code);

  const write = async (next: string | null) => {
    setBusy(true);
    setError(null);
    try {
      setMyProfile(await savePhone(next));
      return true;
    } catch {
      setError(t("me.phone.saveFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveNew = async () => {
    const parsed = phoneOf(country, typed);
    if ("error" in parsed) return setError(parsed.error);
    const number = parsed.e164;
    if (await write(number)) {
      setTyped("");
      setMode(number === phone && verified ? "view" : "verify");
    }
  };

  const close = () => {
    setMode("view");
    setError(null);
  };

  return (
    <>
      <Hero>
        <Text role="title" numberOfLines={1} style={styles.center}>{phone ?? t("settings.label.noPhoneYet")}</Text>
        {phone ? <PhonePill verified={verified} /> : null}
      </Hero>

      {mode === "view" && !phone ? <Button label={t("settings.label.addPhone")} onPress={() => setMode("edit")} /> : null}

      {mode === "view" && phone ? (
        <SettingsGroup onPaper>
          {!verified ? <SettingsRow icon="shield-check" label={t("settings.label.verify")} onPress={() => setMode("verify")} /> : null}
          <SettingsRow icon="pencil" label={t("settings.label.change")} onPress={() => setMode("edit")} />
          <SettingsRow icon="trash-2" label={t("app.label.remove")} onPress={() => void (busy ? null : write(null))} />
        </SettingsGroup>
      ) : null}

      {mode === "edit" ? (
        <SettingsGroup onPaper inset>
          <View style={styles.panel}>
            <View style={styles.field}>
              <CountryChip code={code} onChange={setCode} />
              <TextInput
                accessibilityLabel={t("signIn.phoneLabel")}
                value={typed}
                onChangeText={(v) => {
                  setTyped(v);
                  setError(null);
                }}
                placeholder="55 1234 5678"
                placeholderTextColor={colors.muted}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                maxFontSizeMultiplier={maxFontSizeMultiplier}
                style={styles.input}
              />
            </View>
            <Button label={t("settings.label.save")} pill busy={busy} disabled={!typed.trim()} onPress={() => void saveNew()} />
            <Button label={t("app.label.cancel")} kind="grey" pill disabled={busy} onPress={close} />
          </View>
        </SettingsGroup>
      ) : null}

      {mode === "verify" && phone ? (
        <SettingsGroup onPaper inset>
          <PhoneVerify phone={phone} onDone={close} />
        </SettingsGroup>
      ) : null}

      {error ? <Text role="small" tone="danger" style={styles.under}>{error}</Text> : null}
    </>
  );
}

/** The web's pill: green Verified, amber Not verified. */
function PhonePill({ verified }: { verified: boolean }) {
  const t = useT();
  return <StatusBox status={verified ? { label: t("settings.label.verified"), tone: "green" } : { label: t("settings.label.notVerified"), tone: "amber" }} />;
}

/** Auth texts a 6-digit code to the saved number; the typed code makes it the
 *  account's number. Re-saving the same number brings phone_verified back. */
function PhoneVerify({ phone, onDone }: { phone: string; onDone: () => void }) {
  const t = useT();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The code was right but the profile did not read back: the button reads
  // it again instead of asking for a code.
  const [confirmed, setConfirmed] = useState(false);
  // Resend waits a minute after each text, as sign-in's code screen does.
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const send = async () => {
    setError(null);
    setLoading(true);
    const refused = await sendPhoneChange(phone).catch((err: Error) => err);
    setLoading(false);
    if (refused) return setError(authMessage(refused));
    setCode("");
    setSent(true);
    setWait(RESEND_SECONDS);
  };

  const reread = async () => {
    setError(null);
    setLoading(true);
    const read = await savePhone(phone).then(
      (profile) => {
        setMyProfile(profile);
        return true;
      },
      () => false,
    );
    setLoading(false);
    if (read) return onDone();
    setConfirmed(true);
    setError(t("me.phone.rereadFailed"));
  };

  const verify = async () => {
    setError(null);
    if (code.length !== OTP_LENGTH) return setError(t("me.phone.enterCode", { digits: OTP_LENGTH }));
    setLoading(true);
    const refused = await verifyPhoneChange(phone, code).catch((err: Error) => err);
    setLoading(false);
    if (refused) return setError(authMessage(refused));
    await reread();
  };

  return (
    <View style={styles.verify}>
      <Text role="small" tone="muted">
        {t(sent ? "me.phone.texted" : "me.phone.willText", { digits: OTP_LENGTH, phone }).replace(/<\/?phone>/g, "")}
      </Text>
      {sent && !confirmed ? (
        <TextInput
          accessibilityLabel={t("settings.label.digitCode", { digits: OTP_LENGTH })}
          value={code}
          onChangeText={(v) => setCode(v.replace(/\D/g, "").slice(0, OTP_LENGTH))}
          placeholder="123456"
          placeholderTextColor={colors.muted}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="sms-otp"
          maxLength={OTP_LENGTH}
          maxFontSizeMultiplier={maxFontSizeMultiplier}
          autoFocus
          style={styles.code}
        />
      ) : null}
      {error ? <Text role="small" tone="danger">{error}</Text> : null}
      {confirmed ? (
        <Button label={t("app.label.tryAgain")} pill busy={loading} onPress={() => void reread()} />
      ) : (
        <Button
          label={sent ? t("settings.label.verify") : t("settings.label.textMeTheCode")}
          pill
          busy={loading}
          disabled={sent && code.length !== OTP_LENGTH}
          onPress={() => void (sent ? verify() : send())}
        />
      )}
      {sent && !confirmed ? (
        <Button
          label={wait > 0 ? t("signIn.resendIn", { seconds: wait }) : t("signIn.resend")}
          kind="quiet"
          disabled={loading || wait > 0}
          onPress={() => void send()}
        />
      ) : null}
      <Button label={t("settings.label.notNow")} kind="quiet" disabled={loading} onPress={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg },
  hero: { alignItems: "center", gap: space.sm, paddingTop: space.md },
  circle: { width: 80, height: 80, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
  center: { textAlign: "center" },
  loading: { height: 28, width: 160, borderRadius: radius.base },
  under: { paddingHorizontal: space.xs },
  panel: { gap: space.md, paddingTop: space.xs },
  field: { height: 56, flexDirection: "row", overflow: "hidden", borderRadius: radius.full, backgroundColor: colors.fill },
  input: { letterSpacing: 0, ...type.body, lineHeight: undefined, flex: 1, paddingHorizontal: 12, color: colors.ink },
  verify: { gap: space.md, paddingTop: space.xs },
  code: { ...type.title, lineHeight: undefined, height: 56, borderRadius: radius.lg, backgroundColor: colors.fill, textAlign: "center", letterSpacing: 8, color: colors.ink },
});
