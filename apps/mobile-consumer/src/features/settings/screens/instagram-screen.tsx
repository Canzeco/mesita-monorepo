import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { InstagramChannelMark } from "@/components/channel-marks";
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
        <SettingsGroup title={t("me.onboarding.instagramTitle")}>
          <View style={styles.stack}>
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
            {said ? <Text role="caption" tone="danger">{said}</Text> : null}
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
            <Text role="caption" tone="muted" style={styles.center}>{t("me.instagram.noPassword")}</Text>
          </View>
        </SettingsGroup>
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

  // THE WEB'S LAST ME › INSTAGRAM (MESITA-6345, its InstagramModal on a white
  // page): a "Your Instagram" panel with the mark's chip, the handle over its
  // status (MESITA-6267, so a long handle fits) and Edit; then Verify or the
  // off line; then a "Photo" panel with one grey button.
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <SettingsGroup title={t("me.onboarding.instagramTitle")}>
        <View style={styles.stack}>
          <View style={styles.handleRow}>
            <View style={styles.chip}>
              <InstagramChannelMark size={18} />
            </View>
            <View style={styles.handle}>
              <Text role="strong" numberOfLines={1}>{`@${current}`}</Text>
              <View style={styles.status}>
                <InstagramMark verified={proved} />
                <Text role="small" tone="muted">{proved ? "Verified" : "Not verified"}</Text>
              </View>
            </View>
            <Pressable accessibilityRole="button" onPress={() => setEditing(true)} hitSlop={12} style={styles.edit}>
              <Text role="label" tone="muted" style={styles.underline}>Edit</Text>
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
                style={({ pressed }) => [styles.code, pressed && pressedStyle]}
              >
                <Text role="strong">{claim.code}</Text>
                <Icon name="copy" size={16} />
              </Pressable>
              <Text role="caption" tone="muted">{t("me.instagram.pasteCode", { account: claim.account, handle: claim.handle })}</Text>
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
                  <Text role="caption" tone="muted">{t("me.instagram.waiting")}</Text>
                </View>
              ) : null}
            </>
          ) : !proved ? (
            <>
              {live ? <Button label="Verify" busy={busy} onPress={start} /> : null}
              {channel.data?.channel === "off" ? <Text role="caption" tone="muted" style={styles.center}>{t("me.instagram.verifyOff")}</Text> : null}
            </>
          ) : null}
          {problemLine ? <Text role="caption" tone="danger">{problemLine}</Text> : null}
          {said ? <Text role="caption" tone="muted">{said}</Text> : null}
        </View>
      </SettingsGroup>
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
    <SettingsGroup title={t("me.instagram.photoTitle")}>
      <View style={styles.stack} testID="instagram-photo">
        <Button kind="grey" icon="instagram" label={t("me.instagram.useButton")} busy={busy} onPress={() => !busy && setAsking(true)} />
        {line ? <Text role="caption" tone="muted" style={styles.center}>{line}</Text> : null}
        <InstagramPhotoAsk handle={handle} open={asking} onConfirm={save} onCancel={() => setAsking(false)} />
      </View>
    </SettingsGroup>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg },
  stack: { gap: space.md, paddingTop: space.xs },
  handleRow: { flexDirection: "row", alignItems: "center", gap: space.md },
  chip: { width: 36, height: 36, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  handle: { flex: 1, minWidth: 0, gap: 2 },
  status: { flexDirection: "row", alignItems: "center", gap: 6 },
  edit: { minHeight: 44, justifyContent: "center" },
  underline: { textDecorationLine: "underline" },
  code: { minHeight: 48, flexDirection: "row", gap: space.sm, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  waiting: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  center: { textAlign: "center" },
  pair: { flexDirection: "row", gap: space.sm },
  half: { flex: 1 },
});
