import { useEffect, useState } from "react";
import { BackHandler, Platform, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import DateTimePicker, { DateTimePickerAndroid, type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import Animated, { Easing, FadeInDown, FadeInUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { useKeyboardHeight } from "@/components/use-keyboard-height";
import { GreenButton, signOut, useAuthMetadata, useMyProfile } from "@/features/auth";
import { normalizeInstagramHandle } from "@/generated/shared/lib/instagram-handle";
import { errorCopy } from "@/lib/error-copy";
import { isOutcomeUnknown } from "@/lib/reconcile";
import { colors, disabledOpacity, maxFontSizeMultiplier, pressedStyle, radius, type } from "@/theme";

import { checkSignUp, googleFirstNameOf, isoDay, MIN_AGE, SEXES, signUpDraftOf, type Sex, type SignUpDraft } from "../model";
import { InstagramNotSaved, useCreateAccount, type InstagramChoice } from "../queries";
import { useLocale, useT } from "@/lib/i18n/useT";
import { dateTag } from "@/lib/i18n/date-tag";

// FOUR STEPS, FOUR PAGES (Pato, 2026-12-06, MESITA-6256), the web's
// OnboardForm: Name (first only) · Sex · Birthday · Instagram, one question per
// screen, in MESITA-5299's Typeform shell: a thin progress line, a number
// badge, a big title, one grey line, underline answers, A/B/C rows for sex,
// the next step rising in from below and ‹ Back beside the button. A tap on
// a sex row picks it and moves on (no green button there). The birthday is
// picked (MESITA-6277, the web's MESITA-6276: an iOS spinner under the
// line; Android's date dialog on a tap) and saved as birthday and
// birth_year (model.ts checkSignUp). No last
// name (the booking asks it) and no phone step. Nothing is sent until Create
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
  { title: "me.onboarding.nameTitle", line: "me.onboarding.nameLine" },
  { title: "me.onboarding.sexTitle", line: "me.onboarding.sexLine" },
  { title: "me.onboarding.ageTitle", line: "me.onboarding.ageLine" },
  // FIND FRIENDS, NOT BE FOUND (Pato, MESITA-5322, the web's: "humans like to observe
  // but don't love to be observed"): the line says what the guest gets.
  { title: "me.onboarding.instagramTitle", line: "me.onboarding.instagramLine" },
] as const;
const UNDER_18_NOTE = "me.onboarding.under18";
const INSTAGRAM_FAILED = "me.onboarding.instagramFailed";
const INSTAGRAM_LATER = "me.onboarding.instagramLater";
const COUNT = STEPS.length;
const SEX_STEP = 1;
const BIRTHDAY_STEP = 2;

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

  // A Google account's first name prefills Name (the web's OnboardForm).
  const googleFirstName = googleFirstNameOf(useAuthMetadata());
  const draft: SignUpDraft = { ...signUpDraftOf(profile, googleFirstName), ...typed };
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
    if (step === 0 && errors?.firstName) return errors.firstName;
    if (step === SEX_STEP && errors?.sex) return errors.sex;
    if (step === BIRTHDAY_STEP && errors?.birthday) return errors.birthday;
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
      return go(errors?.firstName ? 0 : errors?.sex ? SEX_STEP : BIRTHDAY_STEP);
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
    go(BIRTHDAY_STEP);
  }

  const meta = STEPS[step];
  const label = phase === "a1" ? "Try again" : step === COUNT - 1 ? "Create account" : "Next";
  // The sex step has no green button: a row is the answer and the way on.
  const showPrimary = phase === "a1" || step !== SEX_STEP;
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
            {t(meta.line, { age: MIN_AGE })}
          </Text>

          <View style={styles.answers}>
            {step === 0 ? (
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
                onSubmitEditing={next}
                testID="first-name"
              />
            ) : null}

            {step === SEX_STEP ? (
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

            {step === BIRTHDAY_STEP ? (
              <BirthdayField
                label={t("me.onboarding.ageLabel")}
                placeholder={t("me.onboarding.birthdayPick")}
                value={draft.birthday}
                onChange={set("birthday")}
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
          {showPrimary ? (
            <View style={styles.primary}>
              <GreenButton label={label} busy={busy} onPress={next} testID="onboard-next" />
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
/** The birthday: the chosen date on the line; iOS keeps a dark spinner
 *  under it, Android opens its date dialog on a tap. Untouched, nothing is
 *  chosen (the spinner starts on 1 Jan 2000). */
function BirthdayField(props: { label: string; placeholder: string; value: string; onChange: (iso: string) => void }) {
  const { label, placeholder, value, onChange } = props;
  const tag = dateTag(useLocale());
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const picked = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
  const start = picked ?? new Date(2000, 0, 1);
  const today = new Date();
  const oldest = new Date(1900, 0, 1);
  const onPick = (e: DateTimePickerEvent, d?: Date) => {
    if (e.type === "set" && d) onChange(isoDay(d));
  };
  const ios = Platform.OS === "ios";
  const shown = picked ? picked.toLocaleDateString(tag, { day: "numeric", month: "long", year: "numeric" }) : placeholder;
  return (
    <View style={styles.field}>
      <Text role="label" tone="onInkSoft">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        disabled={ios}
        onPress={() =>
          DateTimePickerAndroid.open({ value: start, mode: "date", maximumDate: today, minimumDate: oldest, onChange: onPick })
        }
        style={({ pressed }) => [styles.underline, pressed && pressedStyle]}
        testID="birthday"
      >
        <Text role="answer" tone={picked ? "onPhoto" : "onPhotoLine"}>
          {shown}
        </Text>
      </Pressable>
      {ios ? (
        <DateTimePicker
          value={start}
          mode="date"
          display="spinner"
          themeVariant="dark"
          locale={tag}
          maximumDate={today}
          minimumDate={oldest}
          onChange={onPick}
        />
      ) : null}
    </View>
  );
}

function Underline({ label, ...input }: TextInputProps & { label: string }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text role="label" tone="onInkSoft">
        {label}
      </Text>
      <TextInput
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
