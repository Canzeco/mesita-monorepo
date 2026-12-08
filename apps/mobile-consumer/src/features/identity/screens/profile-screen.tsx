import { useMutation } from "@tanstack/react-query";
import { Image } from "expo-image";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Host, Picker } from "@expo/ui";

import { Button } from "@/components/button";
import { Field, FieldError } from "@/components/field";
import { Icon } from "@/components/icon";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { setMyProfile, useMyProfile } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { isOutcomeUnknown } from "@/lib/reconcile";
import { colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import { saveSocialLevel } from "../api";
import { useAvatarUpload } from "../avatar";
import { birthYears, checkDraft, draftOf, SEXES, type Draft } from "../model";
import { useSaveDetails } from "../queries";
import { useT } from "@/lib/i18n/useT";

// `sub` is a catalog key (MESITA-5833), the web's me.privacy.<level>; the
// level's name stays English. TWO CHOICES (the web's MESITA-6264, ported
// MESITA-6292): Private or Public; a stored "instagram" level reads as
// Public, and "instagram" is never written.
const LEVELS = [
  { level: "private" as const, title: "Private", sub: "me.privacy.private" },
  { level: "public" as const, title: "Public", sub: "me.privacy.public" },
];

/** The choice a stored level shows as. */
const choiceOf = (level: string | null | undefined) => (level === "instagram" ? "public" : level);

/** First name, last name, sex, and year of birth. The same fields as the web. */
export function ProfileScreen() {
  const t = useT();
  const profile = useMyProfile().data;
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const [savedUntil, setSavedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const save = useSaveDetails();
  const addPhoto = useAvatarUpload();
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const privacy = useMutation({
    mutationFn: saveSocialLevel,
    onSuccess: (next) => setMyProfile(next),
  });
  const copy = useErrorCopy(save.error);
  // A refused privacy change is said under its row, as on the web.
  const privacyCopy = useErrorCopy(privacy.error);
  const draft: Draft = { ...draftOf(profile), ...typed };
  const set = (key: keyof Draft) => (value: string) => setTyped((current) => ({ ...current, [key]: value }));
  const { details, errors } = checkDraft(draft);
  const dirty = Object.keys(typed).length > 0;
  const minor = profile?.socialLock === "minor";
  useEffect(() => {
    if (savedUntil <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), savedUntil - Date.now());
    return () => clearTimeout(timer);
  }, [savedUntil]);
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {/* THE PHOTO IS A DOOR TOO (MESITA-5149, the web's EditProfileSheet):
          96px, centred above the fields, with the camera badge and
          "Change photo" under it — reuses MESITA-5382's upload hook. */}
      <View style={styles.photoRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addPhoto.uploading ? "Adding your photo" : "Change profile photo"}
          disabled={addPhoto.uploading}
          onPress={() => void addPhoto.open()}
          style={({ pressed }) => [styles.avatarButton, pressed && pressedStyle]}
        >
          {addPhoto.previewUrl ?? profile?.avatarUrl ? (
            <Image source={addPhoto.previewUrl ?? profile?.avatarUrl} style={styles.avatar} contentFit="cover" />
          ) : (
            <View style={styles.avatar} />
          )}
          {addPhoto.uploading ? (
            <View style={styles.avatarScrim}>
              <ActivityIndicator size="small" color={colors.onInk} />
            </View>
          ) : null}
          <View style={styles.avatarBadge}>
            <Icon strokeWidth={2.25} name="camera" size={14} color={colors.onInk} />
          </View>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={addPhoto.uploading} onPress={() => void addPhoto.open()}>
          <Text role="label">{addPhoto.uploading ? "Uploading…" : "Change photo"}</Text>
        </Pressable>
      </View>
      <Field label={t("me.profile.field.firstName")} value={draft.firstName} onChangeText={set("firstName")} autoCapitalize="words" textContentType="givenName" />
      <Field label={t("me.profile.field.lastName")} value={draft.lastName} onChangeText={set("lastName")} autoCapitalize="words" textContentType="familyName" />
      <View style={styles.field}>
        <Text role="tag" tone="muted">{t("me.profile.field.sex")}</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {SEXES.map(({ value }) => {
            const on = draft.sex === value;
            return (
              <Pressable key={value} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => set("sex")(value)} style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && pressedStyle]}>
                <Text role="label" tone={on ? "onInk" : "ink"}>{t(`me.profile.sex.${value}`)}</Text>
              </Pressable>
            );
          })}
        </View>
        {errors?.sex ? <FieldError>{errors.sex}</FieldError> : null}
      </View>
      <View style={styles.field}>
        <Text role="tag" tone="muted">{t("me.profile.field.birthYear")}</Text>
        {/* A minor's year is what keeps them Private (the web's
            EditProfileSheet, MESITA-4850; ported MESITA-6292): it cannot
            be changed here, so no picker sits over it. */}
        <View style={[styles.year, minor && styles.locked]} accessibilityState={{ disabled: minor }}>
          <Text role="small" tone={draft.birthYear && !minor ? "ink" : "muted"}>{draft.birthYear || t("me.profile.year")}</Text>
          {minor ? null : <Icon strokeWidth={2.25} name="chevron-down" size={16} color={colors.muted} />}
          {minor ? null : (
            <View style={styles.picker}>
              <Host style={styles.host} colorScheme="light" seedColor={colors.ink}>
                <Picker selectedValue={draft.birthYear} onValueChange={set("birthYear")} accessibilityLabel={t("me.profile.field.birthYear")}>
                  <Picker.Item label="Year" value="" />
                  {birthYears().map((year) => <Picker.Item key={year} label={year} value={year} />)}
                </Picker>
              </Host>
            </View>
          )}
        </View>
        <Text role="note" tone="muted">{t("me.profile.ageNote")}</Text>
        {errors?.birthYear ? <FieldError>{errors.birthYear}</FieldError> : null}
      </View>
      {profile?.socialLevel ? (
        <Pressable accessibilityRole="button" onPress={() => setPrivacyOpen(true)} style={styles.privacy}>
          <Text role="tag" tone="muted">{t("me.profile.field.privacy")}</Text>
          <Text role="label">{LEVELS.find((row) => row.level === choiceOf(privacy.isPending ? privacy.variables : profile.socialLevel))?.title}</Text>
        </Pressable>
      ) : null}
      {privacy.error ? (
        <FieldError>{isOutcomeUnknown(privacy.error) ? t("me.onboarding.unconfirmed") : privacyCopy.offline ? t("app.error.offline") : privacyCopy.message}</FieldError>
      ) : null}
      <Sheet open={privacyOpen} onClose={() => setPrivacyOpen(false)}>
        <Text role="title">{t("me.profile.field.privacy")}</Text>
        {profile?.socialLock ? (
          <Text role="body" tone="muted">
            {profile.socialLock === "minor"
              ? t("me.privacy.minor")
              : t("me.privacy.noBirthYear")}
          </Text>
        ) : LEVELS.map((row) => (
          <Pressable
            key={row.level}
            accessibilityRole="radio"
            accessibilityState={{ checked: choiceOf(profile?.socialLevel) === row.level }}
            onPress={() => {
              setPrivacyOpen(false);
              if (row.level !== choiceOf(profile?.socialLevel)) privacy.mutate(row.level);
            }}
          >
            <Text role="label">{row.title}</Text>
            <Text role="small" tone="muted">{t(row.sub)}</Text>
          </Pressable>
        ))}
        <Button label="Close" kind="secondary" onPress={() => setPrivacyOpen(false)} />
      </Sheet>
      {save.error ? (
        <FieldError>{isOutcomeUnknown(save.error) ? t("me.onboarding.unconfirmed") : copy.offline ? t("app.error.offline") : copy.message}</FieldError>
      ) : null}
      <Button
        label={save.isPending ? "Saving…" : now < savedUntil && !dirty ? "Saved" : "Save"}
        onPress={() =>
          details &&
          save.mutate(details, {
            onSuccess: () => {
              setTyped({});
              setSavedUntil(Date.now() + 2000);
            },
          })
        }
        busy={save.isPending}
        disabled={!details}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.lg },
  photoRow: { alignItems: "center", gap: space.xs },
  avatarButton: { width: 96, height: 96 },
  avatar: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.fill, overflow: "hidden" },
  avatarScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 48,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.scrim,
  },
  /** The camera badge says the photo is a button (the web's MESITA-4345). */
  avatarBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.page,
    alignItems: "center",
    justifyContent: "center",
  },
  field: { gap: space.xs },
  chips: { flexDirection: "row", gap: space.sm },
  chip: { flex: 1, height: 44, alignItems: "center", justifyContent: "center", borderRadius: radius.xl, backgroundColor: colors.paper },
  chipOn: { backgroundColor: colors.ink },
  year: { minHeight: 44, borderRadius: radius.xl, backgroundColor: colors.paper, paddingHorizontal: space.md, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  locked: { opacity: disabledOpacity },
  picker: { ...StyleSheet.absoluteFill, overflow: "hidden", opacity: 0.02 },
  host: { flex: 1 },
  privacy: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
});
