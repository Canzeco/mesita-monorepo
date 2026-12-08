import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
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
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";
import { useT } from "@/lib/i18n/useT";

// ME › PHONE, ITS OWN PAGE (MESITA-5349), the web's PhonePage + PhoneCard +
// PhoneVerify (MESITA-5295/5307/5346): one row "Phone | Add ›" or the number
// and its pill; a tap opens Verify, Change and Remove. Optional, and never
// shown to other guests.

/** A catalog key (MESITA-5833), the web's. */
const LINE = "me.phone.line";
const OTP_LENGTH = 6;

type Mode = "view" | "open" | "edit" | "verify";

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
  const t = useT();
  const profile = useMyProfile().data;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {profile ? (
        <PhoneCard profile={profile} />
      ) : (
        <View style={[styles.card, styles.row]}>
          <View style={styles.stacked}>
            <Text role="small" tone="muted">Phone</Text>
            <Skeleton style={styles.loading} />
          </View>
        </View>
      )}
      <Text role="caption" tone="muted" style={styles.line}>{t(LINE)}</Text>
    </ScrollView>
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
  // No number: the row opens straight to the field.
  const tap = () => (mode !== "view" ? close() : setMode(phone ? "open" : "edit"));

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={phone ? `Phone ${phone}, ${verified ? "Verified" : "Not verified"}` : "Add a phone"}
        accessibilityState={{ expanded: mode !== "view" }}
        onPress={tap}
        style={({ pressed }) => [styles.row, pressed && pressedStyle]}
      >
        {/* STACKED (the web's last PhoneCard, MESITA-6267): the label over
            the value, so the number gets the card's whole width. */}
        <View style={styles.stacked}>
          <Text role="small" tone="muted">Phone</Text>
          {phone ? (
            <View style={styles.value}>
              <Text role="strong" numberOfLines={1} style={styles.number}>{phone}</Text>
              {verified ? <PhonePill verified /> : null}
            </View>
          ) : (
            <Text tone="muted">Add</Text>
          )}
        </View>
        <View style={mode !== "view" ? styles.turned : null}>
          <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.muted} />
        </View>
      </Pressable>

      {mode === "open" && phone ? (
        <View style={styles.panel}>
          {!verified ? <Button label="Verify" pill onPress={() => setMode("verify")} /> : null}
          <View style={styles.pair}>
            <View style={styles.half}>
              <Button label="Change" kind="grey" pill onPress={() => setMode("edit")} />
            </View>
            <View style={styles.half}>
              <Button label="Remove" kind="grey" pill busy={busy} onPress={() => void write(null).then((ok) => ok && close())} />
            </View>
          </View>
        </View>
      ) : null}

      {mode === "edit" ? (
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
          <Button label="Save" pill busy={busy} disabled={!typed.trim()} onPress={() => void saveNew()} />
          <Button label="Cancel" kind="grey" pill disabled={busy} onPress={close} />
        </View>
      ) : null}

      {mode === "verify" && phone ? (
        <View style={styles.panel}>
          <PhoneVerify phone={phone} onDone={close} />
        </View>
      ) : null}

      {error ? (
        <View style={styles.panel}>
          <Text role="small" tone="danger">{error}</Text>
        </View>
      ) : null}
    </View>
  );
}

/** The web's pill: green Verified; Not verified wears none (the web's last
 *  PhoneCard). */
function PhonePill({ verified }: { verified: boolean }) {
  return <StatusBox status={verified ? { label: "Verified", tone: "green" } : { label: "Not verified", tone: "amber" }} />;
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
      <Text role="body" tone="muted">
        {t(sent ? "me.phone.texted" : "me.phone.willText", { digits: OTP_LENGTH, phone }).replace(/<\/?phone>/g, "")}
      </Text>
      {sent && !confirmed ? (
        <TextInput
          accessibilityLabel={`${OTP_LENGTH}-digit code`}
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
        <Button label="Try again" pill busy={loading} onPress={() => void reread()} />
      ) : (
        <Button
          label={sent ? "Verify" : "Text me the code"}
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
      <Button label="Not now" kind="quiet" disabled={loading} onPress={onDone} />
    </View>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.md },
  loading: { height: 16, width: 128, borderRadius: radius.base },
  line: { paddingHorizontal: space.xs },
  card: { backgroundColor: colors.paper, borderRadius: radius["2xl"], borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
  row: { minHeight: 64, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  stacked: { flex: 1, minWidth: 0, gap: 2 },
  value: { minWidth: 0, flexDirection: "row", alignItems: "center", gap: space.sm },
  number: { flexShrink: 1 },
  turned: { transform: [{ rotate: "90deg" }] },
  panel: { padding: space.lg, gap: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  pair: { flexDirection: "row", gap: space.md },
  half: { flex: 1 },
  field: { height: 56, flexDirection: "row", overflow: "hidden", borderRadius: radius.full, backgroundColor: colors.fill },
  input: { letterSpacing: 0, ...type.body, flex: 1, paddingHorizontal: 12, color: colors.ink },
  verify: { gap: space.md },
  code: { ...type.title, height: 56, borderRadius: radius.lg, backgroundColor: colors.fill, textAlign: "center", letterSpacing: 8, color: colors.ink },
});
