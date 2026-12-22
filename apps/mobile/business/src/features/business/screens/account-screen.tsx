import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Field } from "@/components/field";
import { Icon } from "@/components/icon";
import { Text } from "@/components/text";
import { signOut, useSession } from "@/features/auth";
import { LanguageRow } from "@/features/settings";
import { openOtherApp } from "@/lib/other-app";
import { businessColors as colors, disabledOpacity, pressedStyle, radius, space } from "@/theme";

import { initialsOf } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT, type BusinessT } from "../access/words";
import { NotificationsCard } from "../account/notifications-card";
import { pickAvatar, saveMyName, saveMyPhoto, useFace, useRereadFace, type Face } from "../account/face";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { PlainCard, SettingsRow } from "../components/settings-card";
import { attempt } from "../payments/rules";
import { guardLeave } from "../profile/leave";

const AVATAR = 112;

/** ACCOUNT (web-business account/page.tsx, MESITA-7562 and MESITA-7576;
 *  phone MESITA-7584): you, big, with the photo and name Business keeps for
 *  you (AccountCard), then one Settings card (AccountSettings): Language
 *  while `business_language` is on, the guest app, and Delete account, which
 *  the stores ask of an app you can sign up in; then Notifications, your own
 *  push switches for every place you are on (MESITA-7660: they are the
 *  person's, like language). Your places are on Places. A
 *  failed read still draws the first card, so Sign out is always there.
 *  Signing out leaves the whole app, as on the web. */
export function AccountScreen() {
  const identity = useBusinessIdentity();
  const languageOn = identity.data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const router = useRouter();
  const face = useFace();
  // The places you hold a seat on: your notifications are one set for all of them (MESITA-7660).
  const seats = (identity.data?.places ?? []).filter((p) => p.state === "owner").map((p) => p.place_id);
  const person: Face = face.data ?? { id: null, name: null, email: identity.data?.email ?? null, photo: null, firstName: null, lastName: null };
  // The guest's app, else mesita.ai; a Profile draft asks first (MESITA-6369).
  const toMesita = () => guardLeave(t, () => void openOtherApp("/", "https://mesita.ai"));
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <PageHead title={t("common.label.account")} sub={t("account.sub")} />
      <AccountCard person={person} t={t} />
      <PlainCard title={t("profile.label.settings")}>
        {languageOn ? (
          <SettingsRow label={t("language.title")}>
            <LanguageRow />
            <Text role="voucherNote" tone="muted">
              {t("language.about")}
            </Text>
          </SettingsRow>
        ) : null}
        <SettingsRow label={t("tabs.label.guestApp")} action={<Pill label={t("tabs.label.openMesita")} hint="Open the Mesita app" onPress={toMesita} />}>
          {t("account.guestAbout")}
        </SettingsRow>
        <SettingsRow label="Delete account" action={<Pill label="Delete" hint="Delete your Mesita account" onPress={() => guardLeave(t, () => router.push("/delete-account"))} />}>
          <Text role="voucherNote" tone="muted">
            Closes your Mesita account, the same one in the Mesita app.
          </Text>
        </SettingsRow>
      </PlainCard>
      <NotificationsCard placeIds={seats} t={t} />
    </ScrollView>
  );
}

/** You (the web's AccountCard): your photo, or your initials in a black
 *  circle, with a camera button that changes it; your name over the email and
 *  "Google account"; Edit and Sign out. Edit turns the name into First name
 *  and Last name with Cancel and Save. A refusal is one red line. */
function AccountCard({ person, t }: { person: Face; t: BusinessT }) {
  const router = useRouter();
  const { guestId } = useSession();
  const reread = useRereadFace();
  const [editing, setEditing] = useState(false);
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [busy, setBusy] = useState<null | "photo" | "name" | "out">(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const who = person.name ?? person.email ?? t("account.signedIn");
  const photo = preview ?? person.photo;
  const userId = person.id ?? guestId;

  async function changePhoto() {
    if (!userId || busy) return;
    setError(null);
    const asset = await pickAvatar().catch(() => null);
    if (!asset) return;
    setBusy("photo");
    setPreview(asset.uri);
    const r = await attempt(saveMyPhoto(userId, asset));
    if (!r.ok) setError(t("account.photoFailed", { reason: r.error }));
    else reread();
    setPreview(null);
    setBusy(null);
  }

  async function saveName() {
    if (busy || !first.trim()) return;
    setError(null);
    setBusy("name");
    const r = await attempt(saveMyName(first, last));
    setBusy(null);
    if (!r.ok) return setError(r.error);
    setEditing(false);
    reread();
  }

  return (
    <View style={styles.card} accessibilityLabel={t("tabs.label.yourAccount")}>
      <View style={styles.faceWrap}>
        {photo ? (
          <Image source={{ uri: photo }} style={[styles.avatar, busy === "photo" && styles.dim]} contentFit="cover" />
        ) : (
          <View style={[styles.avatar, styles.initials]}>
            <Text role="hero" tone="onInk">
              {initialsOf(person.name, person.email)}
            </Text>
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("account.photoChange")}
          disabled={!userId || busy !== null}
          onPress={() => void changePhoto()}
          hitSlop={6}
          style={({ pressed }) => [styles.camera, pressed && pressedStyle, (!userId || busy !== null) && styles.off]}
        >
          <Icon name="camera" size={18} color={colors.onInk} />
        </Pressable>
      </View>

      <View style={styles.words}>
        {editing ? (
          <>
            <Field label={t("account.firstName")} value={first} onChangeText={setFirst} autoComplete="given-name" textContentType="givenName" autoFocus />
            <Field label={t("account.lastName")} value={last} onChangeText={setLast} autoComplete="family-name" textContentType="familyName" returnKeyType="done" onSubmitEditing={() => void saveName()} />
          </>
        ) : (
          <>
            <Text role="title">{who}</Text>
            <Text role="small" tone="muted">
              {person.name && person.email ? `${person.email} · ` : ""}
              {t("tabs.label.googleAccount")}
            </Text>
          </>
        )}
        <Text role="small" tone="muted">
          {t(editing ? "account.checksNote" : "account.faceAbout")}
        </Text>
        {error ? (
          <Text role="small" tone="danger" accessibilityRole="alert">
            {error}
          </Text>
        ) : null}
      </View>

      <View style={styles.actions}>
        {editing ? (
          <>
            <Pill
              label={t("common.label.cancel")}
              onPress={() => {
                setEditing(false);
                setError(null);
              }}
            />
            <Pill primary label={busy === "name" ? t("account.saving") : t("account.save")} disabled={busy !== null || !first.trim()} onPress={() => void saveName()} />
          </>
        ) : (
          <>
            <Pill
              label={t("account.edit")}
              disabled={busy !== null}
              onPress={() => {
                setFirst(person.firstName ?? "");
                setLast(person.lastName ?? "");
                setError(null);
                setEditing(true);
              }}
            />
            <Pill
              label={busy === "out" ? "Signing out…" : t("tabs.label.signOut")}
              disabled={busy !== null}
              onPress={() =>
                guardLeave(t, () => {
                  setBusy("out");
                  void signOut().finally(() => router.replace("/"));
                })
              }
            />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  card: { gap: space.lg, padding: space.xl, borderRadius: radius["2xl"], backgroundColor: colors.paper },
  faceWrap: { width: AVATAR, height: AVATAR },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, overflow: "hidden" },
  initials: { backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  dim: { opacity: disabledOpacity },
  camera: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 3,
    borderColor: colors.paper,
    backgroundColor: colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  off: { opacity: disabledOpacity },
  words: { gap: space.xs },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
