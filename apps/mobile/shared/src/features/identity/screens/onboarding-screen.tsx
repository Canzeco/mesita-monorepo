import { useEffect, useRef, useState, type ComponentRef, type Ref } from "react";
import { BackHandler, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { Picker } from "@expo/ui/community/picker";
import Animated, { Easing, FadeInDown, FadeInUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { ActionButton, signOut, useAuthMetadata, useMyProfile } from "@/features/auth";
import { normalizeInstagramHandle } from "@/generated/shared/lib/instagram-handle";
import { errorCopy } from "@/lib/error-copy";
import { isOutcomeUnknown } from "@/lib/reconcile";
import { buttonHeight, colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import { birthYears, checkSignUp, googleNameOf, SEXES, signUpDraftOf, type Sex, type SignUpDraft } from "../model";
import { InstagramNotSaved, useCreateAccount, type InstagramChoice } from "../queries";
import { useT } from "@/lib/i18n/useT";

// FOUR STEPS, FOUR PAGES (Pato, 2026-12-06, MESITA-6256), the web's
// OnboardForm: Name (first and last) · Sex · Year of birth · Instagram, one question per
// screen, in MESITA-5299's Typeform shell: a thin progress line, a number
// badge, a big title and nothing under it (Pato, 2026-12-17: "remove subtitles,
// keep screen clean"), underline answers, A/B/C rows for sex,
// the next step rising in from below and ‹ Back beside the button. A tap on
// a sex row picks it and moves on (no button there). Only the YEAR of birth
// is asked (Pato, 2026-12-07, MESITA-6333: "don't ask month nor day"): one
// wheel of years, never one under 14 (iOS's SwiftUI wheel, Android's picker),
// saved as birth_year (model.ts checkSignUp). The ground is Mesita pink and
// the button white (MESITA-6333: "not black and green"). Both
// names (Pato, 2026-12-17, MESITA-7256), so Reserve asks neither; no phone
// step. Next stays off until the page is answered. A guest from before, with
// everything but a last name, sees the first page alone. Nothing is sent until Create
// account; then the details, then the handle (queries.ts createAccount). If
// the handle fails the account exists: "Try again" or "Skip", no Back
// (Android's Back does nothing here). The handle is saved shown for an adult
// by year; the photo yes stays in Me › Instagram (MESITA-5233).

/** Surely an adult by the year alone, the server's own line (social-level). */
function adultBy(year: number | null): boolean {
  return year !== null && new Date().getUTCFullYear() - year >= 19;
}

// ─── Copy, one block, the same order as the web ────────────────────────────
// Catalog keys (MESITA-5833), read with t().
const STEPS = [
  { title: "me.onboarding.nameTitle" },
  { title: "me.onboarding.sexTitle" },
  { title: "me.onboarding.ageTitle" },
  { title: "me.onboarding.instagramTitle" },
] as const;
const UNDER_18_NOTE = "me.onboarding.under18";
const INSTAGRAM_FAILED = "me.onboarding.instagramFailed";
const INSTAGRAM_LATER = "me.onboarding.instagramLater";
const COUNT = STEPS.length;
const SEX_STEP = 1;
const YEAR_STEP = 2;

const MOTION = { duration: 400, easing: Easing.bezier(0.215, 0.61, 0.355, 1) };

type Phase = "steps" | "a1";

export function OnboardingScreen() {
  const t = useT();
  const profile = useMyProfile().data;
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  // Typing wins over a profile that arrives late; a failed save keeps it all.
  const [typed, setTyped] = useState<Partial<SignUpDraft>>({});
  const [instagram, setInstagram] = useState("");
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [phase, setPhase] = useState<Phase>("steps");
  const [error, setError] = useState<string | null>(null);
  const { create, finish } = useCreateAccount();
  const busy = create.isPending || finish.isPending;

  // A Google account's name prefills the first page.
  const stored = signUpDraftOf(profile, googleNameOf(useAuthMetadata()));
  const draft: SignUpDraft = { ...stored, ...typed };
  const lastNameField = useRef<ComponentRef<typeof TextInput>>(null);
  // Only a name is missing: the first page is the whole of it (MESITA-7256).
  const was = checkSignUp(stored).errors;
  const nameOnly = profile !== undefined && !was?.sex && !was?.birthYear;
  const count = nameOnly ? 1 : COUNT;
  const set = (key: keyof SignUpDraft) => (value: string) => {
    setTyped((t) => ({ ...t, [key]: value }));
    setError(null);
  };
  const { details, errors } = checkSignUp(draft);
  // The web's check (MESITA-5985): a username or a profile link, else step 4 says so.
  const typedHandle = instagram.trim() !== "";
  const handle = normalizeInstagramHandle(instagram);
  const adult = adultBy(details?.birthYear ?? null);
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
    if (step === 0 && (errors?.firstName || errors?.lastName)) return errors.firstName ?? errors.lastName ?? null;
    if (step === SEX_STEP && errors?.sex) return errors.sex;
    if (step === YEAR_STEP && errors?.birthYear) return errors.birthYear;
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
    if (step < count - 1) return go(step + 1);
    if (!details) {
      // A field emptied after its step: go back to it.
      return go(errors?.firstName || errors?.lastName ? 0 : errors?.sex ? SEX_STEP : YEAR_STEP);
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

  /** A tap on a sex row picks it and moves on, as on the web. */
  function pickSex(sex: Sex) {
    set("sex")(sex);
    go(YEAR_STEP);
  }

  const meta = STEPS[step];
  const label = phase === "a1" ? t("app.label.tryAgain") : nameOnly ? t("me.label.save") : step === COUNT - 1 ? t("me.label.createAccount") : t("me.label.next");
  // The sex step has no button: a row is the answer and the way on.
  const showPrimary = phase === "a1" || step !== SEX_STEP;
  const bottom = keyboard > 0 ? keyboard : insets.bottom;

  return (
    <View style={[styles.ground, { paddingTop: insets.top, paddingBottom: bottom }]}>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: count, now: step + 1 }}>
        <View style={[styles.fill, { width: `${((step + 1) / count) * 100}%` }]} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scroll}>
        <Animated.View
          key={`${step}-${phase}`}
          entering={(dir === 1 ? FadeInUp : FadeInDown).duration(MOTION.duration).easing(MOTION.easing)}
          style={styles.block}
        >
          <View style={styles.badge} accessibilityLabel={t("me.onboarding.stepSpoken", { n: step + 1, count: String(count) })}>
            <Text role="label" tone="onPhoto">
              {String(step + 1)}
            </Text>
          </View>
          <Text role="title" tone="onPhoto" accessibilityRole="header" style={styles.title}>
            {t(meta.title)}
          </Text>

          <View style={styles.answers}>
            {/* Side by side, so both show above the keyboard. */}
            {step === 0 ? (
              <View style={styles.names}>
                <Underline
                  label={t("me.profile.field.firstName")}
                  value={draft.firstName}
                  onChangeText={set("firstName")}
                  placeholder="Ana"
                  maxLength={60}
                  textContentType="givenName"
                  autoComplete="given-name"
                  autoCapitalize="words"
                  autoFocus
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => lastNameField.current?.focus()}
                  testID="first-name"
                />
                <Underline
                  ref={lastNameField}
                  label={t("me.profile.field.lastName")}
                  value={draft.lastName}
                  onChangeText={set("lastName")}
                  placeholder="López"
                  maxLength={60}
                  textContentType="familyName"
                  autoComplete="family-name"
                  autoCapitalize="words"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={next}
                  testID="last-name"
                />
              </View>
            ) : null}

            {step === SEX_STEP ? (
              <View style={styles.rows} accessibilityRole="radiogroup" accessibilityLabel={t("me.label.sex")}>
                {SEXES.map(({ value }, i) => {
                  const text = t(`me.profile.sex.${value}`);
                  const on = draft.sex === value;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={text}
                      disabled={busy}
                      onPress={() => pickSex(value)}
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
            ) : null}

            {step === YEAR_STEP ? (
              <YearField
                label={t("me.onboarding.ageLabel")}
                placeholder={t("me.onboarding.yearPick")}
                value={draft.birthYear}
                onChange={set("birthYear")}
              />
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
                    // Optional is said here, since nothing sits under the title.
                    placeholder={t("me.onboarding.usernameOptional")}
                    placeholderTextColor={colors.onPhotoPlaceholder}
                    selectionColor={colors.onPhoto}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="username"
                    autoFocus
                    returnKeyType="go"
                    onSubmitEditing={next}
                    maxFontSizeMultiplier={maxFontSizeMultiplier}
                    style={[styles.answer, styles.handleInput]}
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
              accessibilityLabel={t("app.label.back")}
              disabled={busy}
              onPress={() => go(step - 1)}
              style={({ pressed }) => [styles.back, pressed && pressedStyle, busy && { opacity: disabledOpacity }]}
            >
              <Icon strokeWidth={2.25} name="chevron-left" size={24} color={colors.onPhoto} />
            </Pressable>
          ) : null}
          {showPrimary ? (
            <View style={styles.primary}>
              <ActionButton label={label} busy={busy} disabled={phase === "steps" && step !== COUNT - 1 && stepError() !== null} onPress={next} testID="onboard-next" onPink />
            </View>
          ) : null}
        </View>
        {phase === "a1" ? (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => finish.mutate(null, { onError: (err) => setError(failureLine(err)) })}
            style={styles.quiet}
          >
            <Text role="strong" tone="onInkSoft">
              {t("me.label.skip")}
            </Text>
          </Pressable>
        ) : null}
        {step === 0 && phase === "steps" ? (
          <Pressable accessibilityRole="button" onPress={() => void signOut()} style={styles.quiet}>
            <Text role="label" tone="onInkSoft">
              {t("me.label.notYouSignOut")}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/** The year of birth: the chosen year on the line, one wheel of years
 *  under it. Untouched, nothing is chosen (the wheel rests on 2000), so
 *  Next asks for a pick rather than guessing an age. */
function YearField(props: { label: string; placeholder: string; value: string; onChange: (year: string) => void }) {
  const { label, placeholder, value, onChange } = props;
  const years = birthYears();
  const picked = years.includes(value) ? value : null;
  return (
    <View style={styles.field}>
      <Text role="label" tone="onInkSoft">
        {label}
      </Text>
      <View accessibilityLabel={`${label}: ${picked ?? placeholder}`} style={styles.underline} testID="birth-year">
        <Text role="answer" tone={picked ? "onPhoto" : "onPhotoLine"}>
          {picked ?? placeholder}
        </Text>
      </View>
      <Picker
        selectedValue={picked ?? "2000"}
        onValueChange={(year) => onChange(String(year))}
        style={styles.wheel}
      >
        {years.map((year) => (
          <Picker.Item key={year} label={year} value={year} color={colors.onPhoto} />
        ))}
      </Picker>
    </View>
  );
}

/** A Typeform answer: a label, no box, a line under it that lights on focus. */
function Underline({ label, ref, ...input }: TextInputProps & { label: string; ref?: Ref<ComponentRef<typeof TextInput>> }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, styles.half]}>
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
        style={[styles.answer, styles.underline, focused && styles.underlineOn]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  ground: { flex: 1, backgroundColor: colors.onboard },
  track: { height: 2, backgroundColor: colors.onPhotoFill },
  fill: { height: 2, backgroundColor: colors.onPhoto },
  scroll: { flexGrow: 1 },
  block: { paddingHorizontal: space.xl, paddingTop: space.xxl * 3 },
  badge: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.md,
    backgroundColor: colors.onPhotoTint,
  },
  title: { marginTop: space.md },
  answers: { marginTop: space.xxl, gap: space.xl },
  names: { flexDirection: "row", gap: space.lg },
  field: { gap: space.sm },
  half: { flex: 1 },
  // No lineHeight: iOS reuses the native field, and this one's tall line sat
  // every later search box's text below centre (MESITA-7291).
  answer: { ...type.answer, lineHeight: undefined },
  underline: { letterSpacing: 0,
    color: colors.onPhoto,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.onPhotoLine,
  },
  underlineOn: { borderBottomWidth: 2, borderBottomColor: colors.onPhoto },
  wheel: { height: 216 },
  rows: { gap: space.sm },
  row: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.md,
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
  handle: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingVertical: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.onPhotoLine,
  },
  handleInput: { letterSpacing: 0, flex: 1, color: colors.onPhoto, padding: 0 },
  error: { marginTop: space.xl, paddingHorizontal: space.md, paddingVertical: space.md, borderRadius: radius.lg, backgroundColor: colors.onboardError },
  controls: { paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.lg, gap: space.sm },
  buttons: { flexDirection: "row", alignItems: "center", gap: space.md },
  back: {
    width: buttonHeight.main,
    height: buttonHeight.main,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.onInkLine,
  },
  primary: { flex: 1 },
  quiet: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});
