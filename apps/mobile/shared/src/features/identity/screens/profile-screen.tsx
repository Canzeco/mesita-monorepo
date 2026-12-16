import { useMutation } from "@tanstack/react-query";
import { Picker } from "@expo/ui/community/picker";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, Modal, Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { FieldError } from "@/components/field";
import { Icon, type IconName } from "@/components/icon";
import { Spinner } from "@/components/spinner";
import { Text } from "@/components/text";
import { Window } from "@/components/window";
import { setMyProfile, useMyProfile } from "@/features/auth";
import { useErrorCopy } from "@/lib/error-copy";
import { isOutcomeUnknown } from "@/lib/reconcile";
import { colors, maxFontSizeMultiplier, pressedStyle, radius, space, type } from "@/theme";

import { saveSocialLevel } from "../api";
import { useAvatarUpload } from "../avatar";
import { birthYears, checkDraft, draftOf, SEXES, type Draft } from "../model";
import { useSaveDetails } from "../queries";
import { useT } from "@/lib/i18n/useT";

// ME › PROFILE IS THE WEB'S LAST PROFILE (MESITA-6342; the web's
// EditProfileSheet, deleted in MESITA-6289). Pato, 2026-12-07: "this must
// look like the lastest version of the web consumer profile code".
//
//   a white page (the deleted web guest app's MeScreen, MESITA-4000)
//   the 96px photo in a hairline ring, the camera badge, "Change photo"
//   ONE CARD OF ROWS (MESITA-4345): label left, value right, hairlines
//     First name · Last name   typed in the row itself
//     Sex                      a picker: the row opens a window of three
//                              choices (MESITA-4369), never pills
//     Year of birth            the row opens a window with the year wheel;
//                              a minor's year is locked (MESITA-4850)
//     Phone                    the row opens the Phone page (MESITA-6959)
//     Privacy                  the row opens a window, saved on the pick
//                              (MESITA-4854, two levels since MESITA-6264)
//   Save, full width and round under the card: grey and off until a field
//     changes, "Saving…", then "Saved" for two seconds (MESITA-4052)
//
// Until MESITA-6342 the phone drew a grey page of separate white fields, Sex
// as three pills, and a picker 2% opaque laid over Year of birth's label, so
// the year showed twice. The writes are the same: consumer-profile-update,
// the year of birth only (MESITA-6333), never a full birthday.

// `sub` is a catalog key (MESITA-5833), the web's me.privacy.<level>; the
// level's name stays English. TWO CHOICES (the web's MESITA-6264, ported
// MESITA-6292): Private or Public; a stored "instagram" level reads as
// Public, and "instagram" is never written.
const LEVELS = [
  { level: "private" as const, title: "Private", sub: "me.privacy.private", icon: "lock" as IconName },
  { level: "public" as const, title: "Public", sub: "me.privacy.public", icon: "eye" as IconName },
];

/** The choice a stored level shows as. */
const choiceOf = (level: string | null | undefined) => (level === "instagram" ? "public" : level);

/** How long "Saved" stays on the button. */
const SAVED_MS = 2000;

type Open = "sex" | "year" | "privacy" | null;

/** First name, last name, sex, year of birth and privacy. The web's fields. */
export function ProfileScreen() {
  const router = useRouter();
  const t = useT();
  const profile = useMyProfile().data;
  const [typed, setTyped] = useState<Partial<Draft>>({});
  const [savedUntil, setSavedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState<Open>(null);
  const save = useSaveDetails();
  const addPhoto = useAvatarUpload();
  const privacy = useMutation({
    mutationFn: saveSocialLevel,
    onSuccess: (next) => setMyProfile(next),
  });
  const copy = useErrorCopy(save.error);
  // A refused privacy change is said under the card, as on the web.
  const privacyCopy = useErrorCopy(privacy.error);
  const stored = draftOf(profile);
  const draft: Draft = { ...stored, ...typed };
  const set = (key: keyof Draft) => (value: string) => {
    save.reset();
    setTyped((current) => {
      const next = { ...current, [key]: value };
      // Back to what is stored: nothing waits to be saved.
      if (value === stored[key]) delete next[key];
      return next;
    });
  };
  const { details, errors } = checkDraft(draft);
  const dirty = Object.keys(typed).length > 0;
  const minor = profile?.socialLock === "minor";
  const level = choiceOf(privacy.isPending ? privacy.variables : profile?.socialLevel);
  const close = () => setOpen(null);
  useEffect(() => {
    if (savedUntil <= Date.now()) return;
    const timer = setTimeout(() => setNow(Date.now()), savedUntil - Date.now());
    return () => clearTimeout(timer);
  }, [savedUntil]);
  // The first thing wrong, said over Save once the guest has changed something.
  const wrong = dirty && errors ? Object.values(errors)[0] : null;
  const saved = now < savedUntil && !dirty;
  const avatarUrl = addPhoto.previewUrl ?? profile?.avatarUrl;
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.content}>
      {/* THE PHOTO IS A DOOR TOO (MESITA-5149): 96px in a hairline ring,
          the camera badge, and "Change photo" under it (MESITA-5382's
          upload hook). */}
      <View style={styles.photoRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addPhoto.uploading ? "Adding your photo" : "Change profile photo"}
          disabled={addPhoto.uploading}
          onPress={() => void addPhoto.open()}
          style={({ pressed }) => [styles.avatarButton, pressed && pressedStyle]}
        >
          <View style={styles.avatar}>
            {avatarUrl ? (
              <Image source={avatarUrl} style={StyleSheet.absoluteFill} contentFit="cover" />
            ) : (
              <Icon strokeWidth={2} name="user" size={40} color={colors.muted} />
            )}
            {addPhoto.uploading ? (
              <View style={styles.avatarScrim}>
                <ActivityIndicator size="small" color={colors.onInk} />
              </View>
            ) : null}
          </View>
          <View style={styles.avatarBadge}>
            <Icon strokeWidth={2.25} name="camera" size={16} color={colors.onInk} />
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={addPhoto.uploading}
          onPress={() => void addPhoto.open()}
          style={({ pressed }) => [styles.changePhoto, pressed && pressedStyle]}
        >
          <Text role="label">{addPhoto.uploading ? "Uploading…" : "Change photo"}</Text>
        </Pressable>
      </View>

      <View style={styles.card}>
        <TextRow
          label={t("me.profile.field.firstName")}
          value={draft.firstName}
          onChangeText={set("firstName")}
          autoCapitalize="words"
          textContentType="givenName"
        />
        <TextRow
          label={t("me.profile.field.lastName")}
          value={draft.lastName}
          onChangeText={set("lastName")}
          autoCapitalize="words"
          textContentType="familyName"
        />
        <PickRow
          label={t("me.profile.field.sex")}
          value={draft.sex ? t(`me.profile.sex.${draft.sex}`) : null}
          placeholder={t("me.profile.choose")}
          onPress={() => setOpen("sex")}
        />
        <PickRow
          label={t("me.profile.field.birthYear")}
          value={draft.birthYear || null}
          placeholder={t("me.profile.year")}
          locked={minor}
          onPress={() => setOpen("year")}
        />
        {/* Phone lives here, not on Me (MESITA-6959): the row opens the Phone page. */}
        <PickRow
          label="Phone"
          value={profile?.phone?.trim() || null}
          placeholder={t("me.phone.notSet")}
          chevron="chevron-right"
          onPress={() => router.push("/me/phone")}
        />
        {profile?.socialLevel ? (
          <PickRow
            label={t("me.profile.field.privacy")}
            value={LEVELS.find((row) => row.level === level)?.title ?? null}
            placeholder=""
            onPress={() => setOpen("privacy")}
          />
        ) : null}
      </View>
      {privacy.error ? (
        <FieldError>{isOutcomeUnknown(privacy.error) ? t("me.onboarding.unconfirmed") : privacyCopy.offline ? t("app.error.offline") : privacyCopy.message}</FieldError>
      ) : null}

      {save.error ? (
        <FieldError>{isOutcomeUnknown(save.error) ? t("me.onboarding.unconfirmed") : copy.offline ? t("app.error.offline") : copy.message}</FieldError>
      ) : wrong ? (
        <FieldError>{wrong}</FieldError>
      ) : null}
      <SaveButton
        label={save.isPending ? "Saving…" : saved ? "Saved" : "Save"}
        done={saved}
        busy={save.isPending}
        off={!dirty || !details || addPhoto.uploading}
        onPress={() =>
          details &&
          save.mutate(details, {
            onSuccess: () => {
              setTyped({});
              setSavedUntil(Date.now() + SAVED_MS);
            },
          })
        }
      />

      {/* THE WINDOWS: the web's native selects and its Privacy dialog. */}
      <Choices open={open === "sex"} title={t("me.profile.field.sex")} onClose={close}>
        {SEXES.map(({ value }) => (
          <Choice
            key={value}
            title={t(`me.profile.sex.${value}`)}
            on={draft.sex === value}
            onPress={() => {
              close();
              set("sex")(value);
            }}
          />
        ))}
      </Choices>
      <Choices open={open === "year"} title={t("me.profile.field.birthYear")} onClose={close}>
        <View style={styles.yearBody}>
          <Picker
            selectedValue={draft.birthYear || "2000"}
            onValueChange={(year) => set("birthYear")(String(year))}
            style={styles.wheel}
          >
            {birthYears().map((year) => (
              <Picker.Item key={year} label={year} value={year} color={colors.ink} />
            ))}
          </Picker>
          <Text role="small" tone="muted">
            {t("me.profile.ageNote")}
          </Text>
          <SaveButton
            label={t("me.profile.done")}
            off={false}
            onPress={() => {
              // Opened and closed with no turn: the wheel's 2000 is the pick.
              if (!draft.birthYear) set("birthYear")("2000");
              close();
            }}
          />
        </View>
      </Choices>
      <Choices open={open === "privacy"} title={t("me.profile.field.privacy")} onClose={close}>
        {profile?.socialLock ? (
          <View style={styles.choice}>
            <View style={styles.chip}>
              <Icon strokeWidth={2.25} name="lock" size={18} />
            </View>
            <View style={styles.choiceWords}>
              <Text role="label">Private</Text>
              <Text role="small" tone="muted">
                {profile.socialLock === "minor" ? t("me.privacy.minor") : t("me.privacy.noBirthYear")}
              </Text>
            </View>
          </View>
        ) : (
          LEVELS.map((row) => (
            <Choice
              key={row.level}
              icon={row.icon}
              title={row.title}
              sub={t(row.sub)}
              on={level === row.level}
              onPress={() => {
                close();
                if (row.level !== choiceOf(profile?.socialLevel)) privacy.mutate(row.level);
              }}
            />
          ))
        )}
      </Choices>
    </FormScroll>
  );
}

/** A typed row: the label left, the value typed in place, borderless. */
function TextRow({ label, ...input }: TextInputProps & { label: string }) {
  return (
    <View style={styles.row}>
      <Text role="small" tone="muted" style={styles.rowLabel}>
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        placeholder={label}
        placeholderTextColor={colors.muted}
        maxFontSizeMultiplier={maxFontSizeMultiplier}
        {...input}
        style={styles.rowInput}
      />
    </View>
  );
}

/** A picked row: the label left, the value, a chevron; it opens a window. */
function PickRow(props: { label: string; value: string | null; placeholder: string; locked?: boolean; chevron?: IconName; onPress: () => void }) {
  const { label, value, placeholder, locked = false, chevron = "chevron-down", onPress } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? placeholder}`}
      accessibilityState={{ disabled: locked }}
      disabled={locked}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <Text role="small" tone="muted" style={styles.rowLabel}>
        {label}
      </Text>
      <Text role={value ? "strong" : "body"} tone={value ? "ink" : "muted"} numberOfLines={1} style={styles.rowValue}>
        {value ?? placeholder}
      </Text>
      {locked ? null : <Icon strokeWidth={2.25} name={chevron} size={16} color={colors.muted} />}
    </Pressable>
  );
}

/** The web's LocalDialog: a card over the dimmed screen, a title and ×. */
function Choices({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Modal transparent visible={open} animationType="fade" onRequestClose={onClose}>
      <Window title={title} label={title} onClose={onClose}>
        <View style={styles.choices}>{children}</View>
      </Window>
    </Modal>
  );
}

function Choice(props: { title: string; sub?: string; icon?: IconName; on: boolean; onPress: () => void }) {
  const { title, sub, icon, on, onPress } = props;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={onPress}
      style={({ pressed }) => [styles.choice, pressed && styles.rowPressed]}
    >
      {icon ? (
        <View style={styles.chip}>
          <Icon strokeWidth={2.25} name={icon} size={18} />
        </View>
      ) : null}
      <View style={styles.choiceWords}>
        <Text role="label">{title}</Text>
        {sub ? (
          <Text role="small" tone="muted">
            {sub}
          </Text>
        ) : null}
      </View>
      <View style={on ? undefined : styles.hidden}>
        <Icon strokeWidth={2.5} name="check" size={20} color={colors.ink} />
      </View>
    </Pressable>
  );
}

/** The web's Save: full width, 48 tall, round; off, it is grey. */
function SaveButton(props: { label: string; off: boolean; busy?: boolean; done?: boolean; onPress: () => void }) {
  const { label, off, busy = false, done = false, onPress } = props;
  const grey = off && !busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off || busy, busy }}
      disabled={off || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.save, grey && styles.saveOff, pressed && pressedStyle]}
    >
      {busy ? <Spinner onInk /> : null}
      {done ? <Icon strokeWidth={2.5} name="check" size={16} color={grey ? colors.muted : colors.onInk} /> : null}
      <Text role="strong" tone={grey ? "muted" : "onInk"}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.paper },
  content: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xxl, gap: space.lg },
  photoRow: { alignItems: "center", gap: space.xs },
  avatarButton: { width: 96, height: 96 },
  avatar: {
    width: 96,
    height: 96,
    borderRadius: 48,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.fill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  avatarScrim: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: colors.scrim },
  /** The camera badge says the photo is a button (the web's MESITA-4345):
   *  32px, ink, ringed in the page's white. */
  avatarBadge: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.ink,
    borderWidth: 4,
    borderColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  changePhoto: { minHeight: 44, paddingHorizontal: space.sm, justifyContent: "center" },
  /** The Me grid's own card: bordered, rounded-2xl, rows split by hairlines. */
  card: {
    overflow: "hidden",
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  row: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    marginTop: -1,
  },
  rowPressed: { backgroundColor: colors.fill },
  /** The web's w-28 label column. */
  rowLabel: { width: 112 },
  rowValue: { flex: 1 },
  /** No lineHeight: on iOS a TextInput's lineHeight pushes the text below
   *  the label's middle. */
  rowInput: {
    fontFamily: type.strong.fontFamily,
    fontSize: type.strong.fontSize,
    fontWeight: type.strong.fontWeight,
    flex: 1,
    height: "100%",
    color: colors.ink,
    padding: 0,
  },
  save: {
    height: 48,
    flexDirection: "row",
    gap: space.sm,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.full,
    backgroundColor: colors.ink,
  },
  saveOff: { backgroundColor: colors.fill },
  choices: { paddingVertical: space.xs },
  choice: { minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: 20, paddingVertical: space.md },
  choiceWords: { flex: 1, gap: 2 },
  /** The deleted web guest app's IconChip: a 36px rounded grey box. */
  chip: { width: 36, height: 36, borderRadius: radius.xl, alignItems: "center", justifyContent: "center", backgroundColor: colors.fill },
  yearBody: { paddingHorizontal: 20, paddingBottom: space.lg, gap: space.md },
  wheel: { height: 216 },
  hidden: { opacity: 0 },
});
