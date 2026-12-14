import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { Icon } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { SettingsGroup } from "@/components/settings-row";
import { Spinner } from "@/components/spinner";
import { Field } from "@/components/field";
import { Text } from "@/components/text";
import { rereadMyProfile, setMyProfile, useMyProfile, useSession, type Profile } from "@/features/auth";
import { saveUsePhoto } from "@/features/identity";
import { EdgeError } from "@/lib/edge";
import { openExternal } from "@/lib/open-external";
import { InstagramPhotoAsk } from "../components/instagram-photo-ask";
import { colors, pressedStyle, radius, space } from "@/theme";

import { disconnectInstagram, instagramChannel, instagramDmStatus, setInstagramHandle, startInstagramDm, type InstagramClaim } from "../hub";
import { useT } from "@/lib/i18n/useT";

/** A catalog key (MESITA-5833). */
const ADD_LINE = "me.instagram.addLine";

/** The web's Me › Instagram (MESITA-5296): the handle, Verified or Not
 *  verified, and Verify (one DM). No VIP, no follower question. Verify shows
 *  only while the server answers channel "dm"; off (Genesis, MESITA-5750)
 *  there is no way to verify, only a line. */
export function InstagramScreen() {
  const t = useT();
  const guestId = useSession().guestId;
  const profile = useMyProfile().data;
  const current = profile?.instagramHandle ?? null;
  const proved = profile?.instagramProvedAt != null;
  const [editing, setEditing] = useState(false);
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [claim, setClaim] = useState<InstagramClaim | null>(null);
  const [sent, setSent] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [problem, setProblem] = useState<"wrong_account" | "expired" | "failed" | null>(null);
  const channel = useQuery({
    queryKey: ["instagram-channel"],
    queryFn: ({ signal }) => instagramChannel(signal),
    enabled: current != null && !editing,
  });
  const refetchChannel = channel.refetch;

  useEffect(() => {
    if (!claim || !sent || !guestId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const status = await instagramDmStatus();
        if (cancelled) return;
        if (status.status === "none" && status.handle === claim.handle && status.provedAt) {
          setClaim(null);
          setSent(false);
          setSaid(t("me.instagram.verified", { handle: claim.handle }));
          await rereadMyProfile(guestId);
          return;
        }
        if (status.status === "expired" || status.status === "none") {
          setClaim(null);
          setSent(false);
          setProblem("expired");
          return;
        }
        setProblem(status.status === "wrong_account" ? "wrong_account" : null);
      } catch (err) {
        // Verifying was switched off mid-claim: stop waiting, show the off line.
        if (err instanceof EdgeError && err.code === "dm_unavailable") {
          if (cancelled) return;
          setClaim(null);
          setSent(false);
          void refetchChannel();
          return;
        }
        // Any other failed read is tried again on the next tick.
      }
      if (!cancelled) timer = setTimeout(() => void tick(), 3000);
    };
    timer = setTimeout(() => void tick(), 3000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [claim, sent, guestId, refetchChannel, t]);

  const save = () => {
    const trimmed = handle.trim().replace(/^@/, "");
    if (!trimmed || busy) return;
    setBusy(true);
    setSaid(null);
    void setInstagramHandle(trimmed)
      .then(async () => {
        if (guestId) await rereadMyProfile(guestId);
        setEditing(false);
        setHandle("");
      })
      .catch(() => setSaid(t("me.instagram.saveFailed")))
      .finally(() => setBusy(false));
  };

  const start = () => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    void startInstagramDm()
      .then((next) => {
        setClaim(next);
        setSent(false);
      })
      .catch((err: unknown) => {
        const name = err instanceof EdgeError ? err.code : "";
        setSaid(name === "dm_unavailable" ? t("me.instagram.dmOff") : null);
        setProblem("failed");
      })
      .finally(() => setBusy(false));
  };

  const remove = () => {
    if (!current) return;
    Alert.alert(t("me.instagram.removeTitle", { handle: current }), t("me.instagram.removeBody"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          setRemoving(true);
          void disconnectInstagram()
            .then(async () => {
              if (guestId) await rereadMyProfile(guestId);
              setEditing(false);
              setClaim(null);
            })
            .catch(() => setSaid(t("me.instagram.removeFailed")))
            .finally(() => setRemoving(false));
        },
      },
    ]);
  };

  if (!current || editing) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Hero title={current ? `@${current}` : t("me.onboarding.instagramTitle")}>
          {current ? null : <Text role="small" tone="muted" style={styles.center}>{t(ADD_LINE)}</Text>}
        </Hero>
        <SettingsGroup>
          <View style={styles.stack}>
            {/* The @ is fixed (MESITA-5301): a typed or pasted "@" is dropped. */}
            <Field
              label={t("me.instagram.usernameLabel")}
              prefix="@"
              placeholder="username"
              value={handle}
              onChangeText={(v) => setHandle(v.replace(/^\s*@/, ""))}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {current ? <Text role="small" tone="muted">{t("me.instagram.newHandle", { handle: current })}</Text> : null}
            {said ? <Text role="small" tone="danger">{said}</Text> : null}
            <Button label={busy ? "Saving…" : current ? "Save" : "Continue"} busy={busy} disabled={handle.trim().length < 1} onPress={save} />
            {current ? (
              <View style={styles.pair}>
                <View style={styles.half}>
                  <Button label="Cancel" kind="grey" onPress={() => setEditing(false)} />
                </View>
                <View style={styles.half}>
                  <Button label="Remove" kind="grey" busy={removing} onPress={remove} />
                </View>
              </View>
            ) : null}
          </View>
        </SettingsGroup>
        <Text role="small" tone="muted" style={styles.under}>{t("me.instagram.noPassword")}</Text>
      </ScrollView>
    );
  }

  const live = channel.data?.channel === "dm";
  const problemLine =
    problem === "wrong_account"
      ? t("me.instagram.wrongAccount", { handle: current })
      : problem === "expired"
        ? t("me.instagram.codeExpired")
        : problem === "failed"
          ? t("me.instagram.codeFailed")
          : null;

  // ME › INSTAGRAM (MESITA-6959): a centred hero (the mark in a grey
  // circle, the handle, its state), then one card of rows (Handle, Profile
  // photo), then a small line under it; verifying follows.
  const photo = profile && !profile.socialLock ? profile : null;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Hero title={`@${current}`}>
        <View style={styles.status}>
          <InstagramMark verified={proved} />
          <Text role="small" tone="muted">{proved ? "Verified" : "Not verified"}</Text>
        </View>
      </Hero>
      <SettingsGroup>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Handle @${current}, Edit`}
          onPress={() => setEditing(true)}
          style={({ pressed }) => [styles.row, pressed && pressedStyle]}
        >
          <Text role="label">Handle</Text>
          <Text role="small" tone="muted" numberOfLines={1} style={styles.value}>{`@${current}`}</Text>
          <Text role="label">Edit</Text>
        </Pressable>
        {photo ? <PhotoRow handle={photo.instagramHandle ?? ""} /> : null}
      </SettingsGroup>
      {photo ? <PhotoLine state={photo.instagramPhotoState} /> : null}
      {claim ? (
        <View style={styles.stack}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("me.instagram.codeSpoken", { code: claim.code })}
            // The code goes to the clipboard, as its spoken label says; it is
            // not sent until the Instagram link opens.
            onPress={() => {
              void Clipboard.setStringAsync(claim.code)
                .then(() => setSaid(t("me.instagram.codeCopied")))
                .catch(() => setSaid(t("me.instagram.copyFailed")));
            }}
            style={({ pressed }) => [styles.code, pressed && pressedStyle]}
          >
            <Text role="strong">{claim.code}</Text>
            <Icon name="copy" size={16} />
          </Pressable>
          <Text role="small" tone="muted">{t("me.instagram.pasteCode", { account: claim.account, handle: claim.handle })}</Text>
          <Button
            label="Send my code on Instagram"
            icon="send"
            onPress={() => {
              if (!claim.link) return;
              void openExternal(claim.link).then((opened) => opened && setSent(true));
            }}
          />
          {sent && problem !== "wrong_account" ? (
            <View style={styles.waiting}>
              <Spinner />
              <Text role="small" tone="muted">{t("me.instagram.waiting")}</Text>
            </View>
          ) : null}
        </View>
      ) : !proved ? (
        <>
          {live ? <Button label="Verify" busy={busy} onPress={start} /> : null}
          {channel.data?.channel === "off" ? <Text role="small" tone="muted" style={styles.center}>{t("me.instagram.verifyOff")}</Text> : null}
        </>
      ) : null}
      {problemLine ? <Text role="small" tone="danger" style={styles.under}>{problemLine}</Text> : null}
      {said ? <Text role="small" tone="muted" style={styles.under}>{said}</Text> : null}
    </ScrollView>
  );
}

/** The page's centred top: the Instagram mark in a grey circle (no colour),
 *  the title large, then what sits under it. */
function Hero({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={styles.hero}>
      <View style={styles.circle}>
        <Icon name="instagram" size={32} strokeWidth={2} />
      </View>
      <Text role="title" numberOfLines={1} style={styles.center}>{title}</Text>
      {children}
    </View>
  );
}

/** The line under the card, the catalogs' me.instagram.photoLine, one per
 *  state the server sends (MESITA-5941); "off" has none. */
function PhotoLine({ state }: { state: Profile["instagramPhotoState"] }) {
  const t = useT();
  const shown = state ?? "not_live";
  if (shown === "off") return null;
  return <Text role="small" tone="muted" style={styles.under}>{t(`me.instagram.photoLine.${shown}`)}</Text>;
}

/** The photo yes as one row (MESITA-5301, MESITA-6959), the web's
 *  PhotoButton: each tap says yes again; the server copies it at the next DM
 *  check. A tap asks first, and the server takes one yes an hour
 *  (MESITA-5342). */
function PhotoRow({ handle }: { handle: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const save = () => {
    setAsking(false);
    setBusy(true);
    saveUsePhoto(true)
      .then((p) => {
        setMyProfile(p);
        Alert.alert(t("me.instagram.copying"));
      })
      .catch((e: unknown) =>
        Alert.alert(e instanceof EdgeError && e.code === "photo_too_soon" ? e.message : t("me.instagram.saveFailed")),
      )
      .finally(() => setBusy(false));
  };
  return (
    <View testID="instagram-photo">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("me.instagram.useButton")}
        accessibilityState={{ busy }}
        disabled={busy}
        onPress={() => !busy && setAsking(true)}
        style={({ pressed }) => [styles.row, pressed && pressedStyle]}
      >
        <Text role="label">Profile photo</Text>
        <Text role="small" tone="muted" numberOfLines={1} style={styles.value}>{t("me.instagram.useButton")}</Text>
        {busy ? <Spinner /> : <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.muted} />}
      </Pressable>
      <InstagramPhotoAsk handle={handle} open={asking} onConfirm={save} onCancel={() => setAsking(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg },
  hero: { alignItems: "center", gap: space.sm, paddingTop: space.md },
  circle: { width: 80, height: 80, borderRadius: radius.full, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
  stack: { gap: space.md },
  row: { minHeight: 44, flexDirection: "row", alignItems: "center", gap: space.md },
  value: { flex: 1, minWidth: 0, textAlign: "right" },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  code: { minHeight: 48, flexDirection: "row", gap: space.sm, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  waiting: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  center: { textAlign: "center" },
  under: { paddingHorizontal: space.xs },
  pair: { flexDirection: "row", gap: space.sm },
  half: { flex: 1 },
});
