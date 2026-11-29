import { Host, Picker } from "@expo/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, StyleSheet, Switch, View } from "react-native";

import { Button } from "@/components/button";
import { Field, FieldError } from "@/components/field";
import { Icon } from "@/components/icon";
import { Screen } from "@/components/screen";
import { Text } from "@/components/text";
import { signOut, useMyProfile } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { isOutcomeUnknown } from "@/lib/reconcile";
import { colors, pressedStyle, radius, space } from "@/theme";

import { birthYears, checkDraft, draftOf, SEXES, type Draft } from "../model";
import { photoCopyLive } from "../api";
import { INSTAGRAM_PHOTO_LABEL, INSTAGRAM_PHOTO_LINE, INSTAGRAM_PHOTO_NOT_SAVED } from "../instagram-photo-copy";
import { useFinishSignUp } from "../queries";

/** Surely an adult by the year alone, the server's own line (social-level). */
function adultBy(year: string): boolean {
  const n = Number(year);
  return Number.isFinite(n) && n > 0 && new Date().getUTCFullYear() - n >= 19;
}

// INSTAGRAM, ITS OWN SECTION (Pato, 2026-11-29, MESITA-5222: "When new users
// signs, ask for instagram"), the web's OnboardForm: after the details, an
// optional username with Skip and "Show my Instagram in Social", on for an
// adult. Nothing is saved until Continue or Skip there, so the profile gate
// holds this screen until both steps are done. Under it, the photo yes
// (MESITA-5233): "Use my Instagram profile picture on Mesita", off, adults
// only; both switches show once a handle is typed. If the yes does not save,
// the guest stays here with the error.
export function OnboardingScreen() {
  const profile = useMyProfile().data;
  // Typing wins over a profile that arrives late; a failed save keeps it all.
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const save = useFinishSignUp();
  const [step, setStep] = useState<"details" | "instagram">("details");
  const [instagram, setInstagram] = useState("");
  const [show, setShow] = useState(true);
  const [usePhoto, setUsePhoto] = useState(false);
  const live = useQuery({
    queryKey: ["instagram-photo-copy-live"],
    queryFn: ({ signal }) => photoCopyLive(signal),
    enabled: step === "instagram",
  });
  const copy = useErrorCopy(save.error);
  const draft: Draft = { ...draftOf(profile), ...typed };
  const set = (key: keyof Draft) => (value: string) => setTyped((t) => ({ ...t, [key]: value }));
  const { details } = checkDraft(draft);

  const submit = () => {
    if (details) setStep("instagram");
  };
  const adult = adultBy(draft.birthYear);
  const handle = instagram.trim().replace(/^@+/, "");
  const finish = (withInstagram: boolean) => {
    if (!details) return setStep("details");
    save.mutate({
      details,
      instagram: withInstagram && handle ? { handle, show: adult && show, ...(adult ? { usePhoto } : {}) } : null,
    });
  };
  const failed = save.error ? (
    <FieldError>
      {isOutcomeUnknown(save.error)
        ? "We could not confirm this was saved. Try again."
        : save.error.message === INSTAGRAM_PHOTO_NOT_SAVED
          ? INSTAGRAM_PHOTO_NOT_SAVED
          : copy.offline
          ? "No connection."
          : `${copy.message} You can skip and add it later in Me.`}
    </FieldError>
  ) : null;

  if (step === "instagram") {
    return (
      <Screen
        footer={
          <View style={styles.footer}>
            <Button label="Continue" onPress={() => finish(true)} busy={save.isPending} disabled={!handle} testID="save-instagram" />
            <Button kind="quiet" label="Skip" onPress={() => finish(false)} disabled={save.isPending} testID="skip-instagram" />
          </View>
        }
      >
        <View>
          <Text role="title">Add your Instagram</Text>
          <Text role="small" tone="muted" style={styles.dek}>
            Optional. Guests near you find you in Social by it.
          </Text>
        </View>
        <View style={styles.fields}>
          <Field
            label="Instagram"
            value={instagram}
            onChangeText={setInstagram}
            placeholder="username"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            testID="instagram"
          />
          {!handle ? null : adult ? (
            <>
              <Pressable accessibilityRole="switch" accessibilityState={{ checked: show }} onPress={() => setShow(!show)} style={styles.show}>
                <View style={styles.showText}>
                  <Text role="label">Show my Instagram in Social</Text>
                  <Text role="note" tone="muted">Guests see your photo, first name and a link to your Instagram.</Text>
                </View>
                <Switch value={show} onValueChange={setShow} trackColor={{ true: colors.ink, false: colors.fill }} />
              </Pressable>
              <Pressable accessibilityRole="switch" accessibilityState={{ checked: usePhoto }} onPress={() => setUsePhoto(!usePhoto)} style={styles.show} testID="instagram-photo">
                <View style={styles.showText}>
                  <Text role="label">{INSTAGRAM_PHOTO_LABEL}</Text>
                  <Text role="note" tone="muted">{INSTAGRAM_PHOTO_LINE[live.data ? "pending" : "not_live"]}</Text>
                </View>
                <Switch value={usePhoto} onValueChange={setUsePhoto} trackColor={{ true: colors.ink, false: colors.fill }} />
              </Pressable>
            </>
          ) : (
            <Text role="note" tone="muted">
              {"Profiles of guests under 18 are always private, so your Instagram won't show."}
            </Text>
          )}
        </View>
        {failed}
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <Button label="Continue" onPress={submit} busy={save.isPending} disabled={!details} testID="save-details" />
      }
    >
      <View>
        <Text role="title">Almost there.</Text>
        <Text role="small" tone="muted" style={styles.dek}>
          {"A few quick details and you're in."}
        </Text>
      </View>
      <View style={styles.fields}>
        <Field
          label="First name"
          value={draft.firstName}
          onChangeText={set("firstName")}
          placeholder="e.g. Ana"
          maxLength={60}
          textContentType="givenName"
          autoComplete="given-name"
          autoCapitalize="words"
          testID="first-name"
        />
        <Field
          label="Last name"
          value={draft.lastName}
          onChangeText={set("lastName")}
          placeholder="e.g. García"
          maxLength={60}
          textContentType="familyName"
          autoComplete="family-name"
          autoCapitalize="words"
          testID="last-name"
        />
        <View style={styles.field}>
          <Text role="tag" tone="muted">
            Sex
          </Text>
          <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Sex">
            {SEXES.map(({ value, label }) => {
              const on = draft.sex === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={label}
                  onPress={() => set("sex")(value)}
                  style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && pressedStyle]}
                >
                  <Text role="label" tone={on ? "onInk" : "ink"}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        <View style={styles.field}>
          <Text role="tag" tone="muted">
            Year of birth
          </Text>
          <View style={styles.year}>
            <Text role="small" tone={draft.birthYear ? "ink" : "muted"} style={styles.yearText}>
              {draft.birthYear || "Year"}
            </Text>
            <Icon strokeWidth={2.25} name="chevron-down" size={16} color={colors.muted} />
            {/* The system's own list, opened by a tap anywhere on the field. */}
            <View style={styles.picker} testID="birth-year">
              <Host style={styles.host} colorScheme="light" seedColor={colors.ink}>
                <Picker selectedValue={draft.birthYear} onValueChange={set("birthYear")} accessibilityLabel="Year of birth">
                  <Picker.Item label="Year" value="" />
                  {birthYears().map((year) => (
                    <Picker.Item key={year} label={year} value={year} />
                  ))}
                </Picker>
              </Host>
            </View>
          </View>
          <Text role="note" tone="muted" style={styles.hint}>
            {"It confirms you're old enough for Mesita. On a public profile, guests see your age."}
          </Text>
        </View>
      </View>
      <Button kind="quiet" label="Sign out" onPress={() => void signOut()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  dek: { marginTop: 8 },
  fields: { marginTop: space.lg, gap: space.xl },
  field: { gap: 4 },
  chips: { flexDirection: "row", gap: 8 },
  chip: {
    flex: 1,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  chipOn: { borderColor: colors.ink, backgroundColor: colors.ink },
  year: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  yearText: { flex: 1 },
  picker: { ...StyleSheet.absoluteFill, overflow: "hidden", opacity: 0.02 },
  host: { flex: 1 },
  hint: { marginTop: 8 },
  footer: { gap: 8 },
  show: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  showText: { flex: 1, gap: 2 },
});
