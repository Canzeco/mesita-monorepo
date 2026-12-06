import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { InstagramMark } from "@/components/instagram-mark";
import { Field } from "@/components/field";
import { Text } from "@/components/text";
import { rereadMyProfile, setMyProfile, useMyProfile, useSession, type Profile } from "@/features/auth";
import { saveUsePhoto } from "@/features/identity";
import { EdgeError } from "@/lib/edge";
import { openExternal } from "@/lib/open-external";
import { InstagramPhotoAsk } from "../components/instagram-photo-ask";
import { colors, radius, space } from "@/theme";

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
    void startInstagramDm(false)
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
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <Text role="strong">{t("me.onboarding.instagramTitle")}</Text>
        {current ? null : <Text role="small" tone="muted">{t(ADD_LINE)}</Text>}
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
        {current ? <Text role="caption" tone="muted">{t("me.instagram.newHandle", { handle: current })}</Text> : null}
        {said ? <Text role="small">{said}</Text> : null}
        <Button label={busy ? "Saving…" : current ? "Save" : "Continue"} busy={busy} disabled={handle.trim().length < 1} onPress={save} />
        {current ? (
          <View style={styles.pair}>
            <Button label="Cancel" kind="quiet" onPress={() => setEditing(false)} />
            <Button label="Remove" kind="danger" busy={removing} onPress={remove} />
          </View>
        ) : null}
        <Text role="caption" tone="muted">{t("me.instagram.noPassword")}</Text>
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

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text role="strong">{t("me.onboarding.instagramTitle")}</Text>
      <View style={styles.handleRow}>
        <Text role="label" style={styles.handle}>{`@${current}`}</Text>
        <InstagramMark verified={proved} size="md" />
        <Text role="label">{proved ? "Verified" : "Not verified"}</Text>
        <Pressable accessibilityRole="button" onPress={() => setEditing(true)}>
          <Text role="label" tone="muted">Edit</Text>
        </Pressable>
      </View>
      {claim ? (
        <>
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
            style={styles.code}
          >
            <Text role="title">{claim.code}</Text>
          </Pressable>
          <Text role="caption" tone="muted">{t("me.instagram.pasteCode", { account: claim.account, handle: claim.handle })}</Text>
          <Button
            label="Send my code on Instagram"
            onPress={() => {
              if (!claim.link) return;
              void openExternal(claim.link).then((opened) => opened && setSent(true));
            }}
          />
          {sent && problem !== "wrong_account" ? <Text role="caption" tone="muted">{t("me.instagram.waiting")}</Text> : null}
        </>
      ) : !proved ? (
        <>
          {live ? <Button label="Verify" busy={busy} onPress={start} /> : null}
          {channel.data?.channel === "off" ? <Text role="caption" tone="muted">{t("me.instagram.verifyOff")}</Text> : null}
        </>
      ) : null}
      {problemLine ? <Text role="small" tone="danger">{problemLine}</Text> : null}
      {said ? <Text role="small">{said}</Text> : null}
      {profile && !profile.socialLock ? <PhotoButton state={profile.instagramPhotoState} handle={profile.instagramHandle ?? ""} /> : null}
    </ScrollView>
  );
}

/** The photo yes as one button (MESITA-5301), the web's PhotoButton: each
 *  tap says yes again; the server copies it at the next DM check. A tap asks
 *  first, and the server takes one yes an hour (MESITA-5342). */
function PhotoButton({ state, handle }: { state: Profile["instagramPhotoState"]; handle: string }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  // The line under the button is the catalogs' me.instagram.photoLine, one
  // per state the server sends (MESITA-5941); "off" has none.
  const shown = state ?? "not_live";
  const line = shown === "off" ? null : t(`me.instagram.photoLine.${shown}`);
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
    <View style={styles.photo} testID="instagram-photo">
      <Button kind="secondary" label={t("me.instagram.useButton")} busy={busy} onPress={() => !busy && setAsking(true)} />
      {line ? <Text role="note" tone="muted">{line}</Text> : null}
      <InstagramPhotoAsk handle={handle} open={asking} onConfirm={save} onCancel={() => setAsking(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  photo: { gap: space.xs, paddingVertical: space.sm },
  content: { padding: space.lg, gap: space.md },
  handleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  handle: { flex: 1 },
  code: { minHeight: 48, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  pair: { flexDirection: "row", gap: space.sm },
});
