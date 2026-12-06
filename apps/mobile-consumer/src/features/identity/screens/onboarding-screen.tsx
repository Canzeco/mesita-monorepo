import { Host, Picker } from "@expo/ui";
import { useEffect, useRef, useState, type ComponentRef, type Ref } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import Animated, { Easing, FadeInDown, FadeInUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { GreenButton, signOut, useMyProfile } from "@/features/auth";
import { normalizeInstagramHandle } from "@/generated/shared/lib/instagram-handle";
import { errorCopy } from "@/lib/error-copy";
import { isOutcomeUnknown } from "@/lib/reconcile";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, type } from "@/theme";

import { birthYears, checkDraft, draftOf, SEXES, type Draft } from "../model";
import { InstagramNotSaved, useCreateAccount, type InstagramChoice } from "../queries";
import { useT } from "@/lib/i18n/useT";

// FOUR STEPS, LIKE TYPEFORM (Pato, 2026-11-30, MESITA-5299), the web's
// OnboardForm: Name · You (sex + year of birth) · Phone · Instagram, one per
// screen, a thin progress line, a number badge, a big title, underline
// answers, A/B/C rows for sex, the next step rising in from below and ‹ Back
// beside the button. Nothing is sent until Create account; then the details,
// then the handle (queries.ts createAccount). If the handle fails the account
// exists: "Try again" or "Skip", no Back (Android's Back does nothing here).
// The app signs in by phone, so step 3 shows that number, Verified. The
// handle is saved shown for an adult by year; the photo yes stays in
// Me › Instagram (MESITA-5233).

/** Surely an adult by the year alone, the server's own line (social-level). */
function adultBy(year: string): boolean {
  const n = Number(year);
  return Number.isFinite(n) && n > 0 && new Date().getUTCFullYear() - n >= 19;
}

// ─── Copy, one block, the same order as the web ────────────────────────────
// Catalog keys (MESITA-5833), read with t().
const STEPS = [
  { title: "me.onboarding.nameTitle", line: "me.onboarding.nameLine" },
  { title: "me.onboarding.aboutTitle", line: "me.onboarding.aboutLine" },
  // The app signs in by phone or Apple: the line says which (PHONE_*_LINE).
  // A number is added and verified in Me › Phone, never here.
  { title: "me.onboarding.phoneTitle", line: null },
  // FIND FRIENDS, NOT BE FOUND (Pato, MESITA-5322, the web's: "humans like to observe
  // but don't love to be observed"): the line says what the guest gets.
  { title: "me.onboarding.instagramTitle", line: "me.onboarding.instagramLine" },
] as const;
const PHONE_SIGNED_IN_LINE = "me.onboarding.phoneSignedIn";
const PHONE_MISSING_LINE = "me.onboarding.phoneMissing";
const UNDER_18_NOTE = "me.onboarding.under18";
const INSTAGRAM_FAILED = "me.onboarding.instagramFailed";
const INSTAGRAM_LATER = "me.onboarding.instagramLater";
const COUNT = STEPS.length;

const MOTION = { duration: 400, easing: Easing.bezier(0.215, 0.61, 0.355, 1) };

type Phase = "steps" | "a1";

export function OnboardingScreen() {
  const t = useT();
  const profile = useMyProfile().data;
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // Typing wins over a profile that arrives late; a failed save keeps it all.
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const [instagram, setInstagram] = useState("");
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [phase, setPhase] = useState<Phase>("steps");
  const [error, setError] = useState<string | null>(null);
  const { create, finish } = useCreateAccount();
  const busy = create.isPending || finish.isPending;
  const lastName = useRef<ComponentRef<typeof TextInput>>(null);

  const draft: Draft = { ...draftOf(profile), ...typed };
  const set = (key: keyof Draft) => (value: string) => {
    setTyped((t) => ({ ...t, [key]: value }));
    setError(null);
  };
  const { details, errors } = checkDraft(draft);
  // The web's check (MESITA-5985): a username or a profile link, else step 4 says so.
  const typedHandle = instagram.trim() !== "";
  const handle = normalizeInstagramHandle(instagram);
  const adult = adultBy(draft.birthYear);
  const choice: InstagramChoice | null = handle ? { handle, show: adult } : null;

  function go(to: number) {
    setDir(to > step ? 1 : -1);
    setStep(to);
    setError(null);
  }

  // Android's Back steps back a step; on the first step it does what it
  // always did; after the details saved it does nothing.
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (busy || phase === "a1") return true;
      if (step === 0) return false;
      setDir(-1);
      setStep(step - 1);
      setError(null);
      return true;
    });
    return () => sub.remove();
  }, [busy, phase, step]);

  function stepError(): string | null {
    if (step === 0) {
      if (errors?.firstName) return t("me.profile.needFirst");
      if (errors?.lastName) return t("me.profile.needLast");
    }
    if (step === 1) {
      if (errors?.sex) return t("me.onboarding.pickOne");
      if (errors?.birthYear) return draft.birthYear ? errors.birthYear : t("me.onboarding.pickYear");
    }
    if (step === COUNT - 1 && typedHandle && !handle) return t("me.onboarding.notAHandle");
    return null;
  }

  function failureLine(err: unknown): string {
    if (err instanceof InstagramNotSaved) return `${err.message || t(INSTAGRAM_FAILED)} ${t(INSTAGRAM_LATER)}`;
    if (isOutcomeUnknown(err)) return t("me.onboarding.unconfirmed");
    // This error's own words, not the render's: the first failure has not reached the hook yet.
    const copy = errorCopy(err, false);
    return copy.offline ? t("app.error.offline") : copy.message;
  }

  function next() {
    if (busy) return;
    if (phase === "a1") {
      if (typedHandle && !handle) return setError(t("me.onboarding.notAHandle"));
      finish.mutate(choice, { onError: (err) => setError(failureLine(err)) });
      return;
    }
    const gap = stepError();
    if (gap) return setError(gap);
    if (step < COUNT - 1) return go(step + 1);
    if (!details) {
      // A field emptied after its step: go back to it.
      return go(errors?.firstName || errors?.lastName ? 0 : 1);
    }
    create.mutate(
      { details, instagram: choice },
      {
        onError: (err) => {
          if (err instanceof InstagramNotSaved) setPhase("a1");
          setError(failureLine(err));
        },
      },
    );
  }

  const meta = STEPS[step];
  const phone = profile?.phone ?? null;
  const label =
    phase === "a1"
      ? "Try again"
      : step === COUNT - 1
        ? "Create account"
        : step === 2 && !phone
          ? "Skip"
          : "OK";
  const bottom = keyboard > 0 ? keyboard : insets.bottom;

  return (
    <View style={[styles.ground, { paddingTop: insets.top, paddingBottom: bottom }]}>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: COUNT, now: step + 1 }}>
        <View style={[styles.fill, { width: `${((step + 1) / COUNT) * 100}%` }]} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <Animated.View
          key={`${step}-${phase}`}
          entering={(dir === 1 ? FadeInUp : FadeInDown).duration(MOTION.duration).easing(MOTION.easing)}
          style={styles.block}
        >
          <View style={styles.badge} accessibilityLabel={t("me.onboarding.stepSpoken", { n: step + 1, count: String(COUNT) })}>
            <Text role="label" tone="onPhoto">
              {String(step + 1)}
            </Text>
          </View>
          <Text role="title" tone="onPhoto" accessibilityRole="header" style={styles.title}>
            {t(meta.title)}
          </Text>
          <Text tone="onInkSoft" style={styles.line}>
            {t(meta.line ?? (phone ? PHONE_SIGNED_IN_LINE : PHONE_MISSING_LINE))}
          </Text>

          <View style={styles.answers}>
            {step === 0 ? (
              <>
                <Underline
                  label={t("me.profile.field.firstName")}
                  value={draft.firstName}
                  onChangeText={set("firstName")}
                  placeholder="e.g. Ana"
                  maxLength={60}
                  textContentType="givenName"
                  autoComplete="given-name"
                  autoCapitalize="words"
                  autoFocus
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => lastName.current?.focus()}
                  testID="first-name"
                />
                <Underline
                  ref={lastName}
                  label={t("me.profile.field.lastName")}
                  value={draft.lastName}
                  onChangeText={set("lastName")}
                  placeholder="e.g. García"
                  maxLength={60}
                  textContentType="familyName"
                  autoComplete="family-name"
                  autoCapitalize="words"
                  returnKeyType="go"
                  onSubmitEditing={next}
                  testID="last-name"
                />
              </>
            ) : null}

            {step === 1 ? (
              <>
                <View style={styles.field}>
                  <Text role="label" tone="onInkSoft">
                    Sex
                  </Text>
                  <View style={styles.rows} accessibilityRole="radiogroup" accessibilityLabel="Sex">
                    {SEXES.map(({ value }, i) => {
                      const text = t(`me.profile.sex.${value}`);
                      const on = draft.sex === value;
                      return (
                        <Pressable
                          key={value}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: on }}
                          accessibilityLabel={text}
                          onPress={() => set("sex")(value)}
                          style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && pressedStyle]}
                        >
                          <View style={[styles.letter, on && styles.letterOn]}>
                            <Text role="label" tone={on ? "ink" : "onPhoto"}>
                              {"ABC"[i]}
                            </Text>
                          </View>
                          <Text tone="onPhoto">{text}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
                <View style={styles.field}>
                  <Text role="label" tone="onInkSoft">
                    {t("me.profile.field.birthYear")}
                  </Text>
                  <View style={styles.year}>
                    <Text role="answer" tone={draft.birthYear ? "onPhoto" : "onPhotoPlaceholder"} style={styles.yearText}>
                      {draft.birthYear || "Year"}
                    </Text>
                    <Icon strokeWidth={2.25} name="chevron-down" size={20} color={colors.onPhotoLine} />
                    {/* The system's own list, opened by a tap anywhere on the field. */}
                    <View style={styles.picker} testID="birth-year">
                      <Host style={styles.host} colorScheme="dark" seedColor={colors.onPhoto}>
                        <Picker selectedValue={draft.birthYear} onValueChange={set("birthYear")} accessibilityLabel={t("me.profile.field.birthYear")}>
                          <Picker.Item label="Year" value="" />
                          {birthYears().map((year) => (
                            <Picker.Item key={year} label={year} value={year} />
                          ))}
                        </Picker>
                      </Host>
                    </View>
                  </View>
                </View>
              </>
            ) : null}

            {step === 2 && phone ? (
              <View style={styles.phone}>
                <Text role="answer" tone="onPhoto" style={styles.numbers}>
                  {phone}
                </Text>
                <View style={styles.verified}>
                  <Text role="tag" tone="statusGreenInk">
                    Verified
                  </Text>
                </View>
              </View>
            ) : null}

            {step === 3 ? (
              <View style={styles.field}>
                <View style={styles.handle}>
                  <Text role="answer" tone="onPhotoLine">
                    @
                  </Text>
                  <TextInput
                    accessibilityLabel={t("me.instagram.usernameLabel")}
                    value={instagram}
                    onChangeText={(v) => {
                      setInstagram(v.replace(/^@+/, ""));
                      setError(null);
                    }}
                    placeholder="username"
                    placeholderTextColor={colors.onPhotoPlaceholder}
                    selectionColor={colors.onPhoto}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="username"
                    autoFocus
                    returnKeyType="go"
                    onSubmitEditing={next}
                    maxFontSizeMultiplier={maxFontSizeMultiplier}
                    style={[type.answer, styles.handleInput]}
                    testID="instagram"
                  />
                </View>
                {handle && !adult ? (
                  <Text role="small" tone="onInkSoft">
                    {t(UNDER_18_NOTE)}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>

          {error ? (
            <View style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Text role="small" tone="onPhoto">
                {`⚠ ${error}`}
              </Text>
            </View>
          ) : null}
        </Animated.View>
      </ScrollView>

      <View style={styles.controls}>
        <View style={styles.buttons}>
          {step > 0 && phase === "steps" ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              disabled={busy}
              onPress={() => go(step - 1)}
              style={({ pressed }) => [styles.back, pressed && pressedStyle, busy && { opacity: disabledOpacity }]}
            >
              <Icon strokeWidth={2.25} name="chevron-left" size={24} color={colors.onPhoto} />
            </Pressable>
          ) : null}
          <View style={styles.primary}>
            <GreenButton label={label} busy={busy} onPress={next} testID="onboard-next" />
          </View>
        </View>
        {phase === "a1" ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => finish.mutate(null, { onError: (err) => setError(failureLine(err)) })}
            style={styles.quiet}
          >
            <Text role="strong" tone="onInkSoft">
              Skip
            </Text>
          </Pressable>
        ) : null}
        {step === 0 && phase === "steps" ? (
          <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.quiet}>
            <Text role="label" tone="onInkSoft">
              Not you? Sign out
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** A Typeform answer: a label, no box, a line under it that lights on focus. */
function Underline({ label, ref, ...input }: TextInputProps & { label: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text role="label" tone="onInkSoft">
        {label}
      </Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        placeholderTextColor={colors.onPhotoPlaceholder}
        selectionColor={colors.onPhoto}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...input}
        style={[type.answer, styles.underline, focused && styles.underlineOn]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: colors.onboard },
  track: { height: 2, backgroundColor: colors.onPhotoFill },
  fill: { height: 2, backgroundColor: colors.onPhoto },
  scroll: { flexGrow: 1 },
  block: { paddingHorizontal: 24, paddingTop: 96 },
  badge: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.onPhotoTint,
  },
  title: { marginTop: 12 },
  line: { marginTop: 8 },
  answers: { marginTop: 32, gap: 24 },
  field: { gap: 8 },
  underline: {
    color: colors.onPhoto,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.onPhotoLine,
  },
  underlineOn: { borderBottomWidth: 2, borderBottomColor: colors.onPhoto },
  rows: { gap: 8 },
  row: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.onInkLine,
  },
  rowOn: { borderWidth: 2, borderColor: colors.onPhoto },
  letter: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.base,
    backgroundColor: colors.onPhotoTint,
  },
  letterOn: { backgroundColor: colors.onPhoto },
  year: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.onPhotoLine,
  },
  yearText: { flex: 1 },
  picker: { ...StyleSheet.absoluteFill, overflow: "hidden", opacity: 0.02 },
  host: { flex: 1 },
  phone: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  numbers: { fontVariant: ["tabular-nums"] },
  verified: {
    height: 24,
    justifyContent: "center",
    paddingHorizontal: 10,
    borderRadius: radius.full,
    backgroundColor: colors.statusGreen,
  },
  handle: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.onPhotoLine,
  },
  handleInput: { flex: 1, color: colors.onPhoto, padding: 0 },
  error: { marginTop: 24, paddingHorizontal: 12, paddingVertical: 10, borderRadius: radius.lg, backgroundColor: colors.onboardError },
  controls: { paddingHorizontal: 24, paddingTop: 16, paddingBottom: 16, gap: 8 },
  buttons: { flexDirection: "row", alignItems: "center", gap: 12 },
  back: {
    width: 56,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.onInkLine,
  },
  primary: { flex: 1 },
  quiet: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
