import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import { Button } from "@/components/button";
import { InstagramMark } from "@/components/instagram-mark";
import { Field } from "@/components/field";
import { Text } from "@/components/text";
import { rereadMyProfile, setMyProfile, useMyProfile, useSession, type Profile } from "@/features/auth";
import { INSTAGRAM_PHOTO_LABEL, INSTAGRAM_PHOTO_LINE, saveUsePhoto } from "@/features/identity";
import { EdgeError } from "@/lib/edge";
import { InstagramPhotoAsk } from "../components/instagram-photo-ask";
import { colors, radius, space } from "@/theme";

import { disconnectInstagram, instagramChannel, instagramDmStatus, setInstagramHandle, startInstagramDm, type InstagramClaim } from "../hub";

const ADD_LINE = "Add your Instagram username. It shows in Social only if you choose Public + Instagram.";

/** The web's Me › Instagram (MESITA-5296): the handle, Verified or Not
 *  verified, and Verify (one DM). No VIP, no follower question. Verify shows
 *  only while the server answers channel "dm"; off (Genesis, MESITA-5750)
 *  there is no way to verify, only a line. */
export function InstagramScreen() {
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
          setSaid(`@${claim.handle} is verified`);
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
  }, [claim, sent, guestId, refetchChannel]);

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
      .catch(() => setSaid("Couldn't save. Try again."))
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
        setSaid(name === "dm_unavailable" ? "Verifying by DM is off right now. The handle is saved." : null);
        setProblem("failed");
      })
      .finally(() => setBusy(false));
  };

  const remove = () => {
    if (!current) return;
    Alert.alert(`Remove @${current}?`, "Its verification goes. A picture that came from Instagram goes too.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () => {
          void disconnectInstagram()
            .then(async () => {
              if (guestId) await rereadMyProfile(guestId);
              setEditing(false);
              setClaim(null);
            })
            .catch(() => setSaid("Couldn't remove it. Try again."));
        },
      },
    ]);
  };

  if (!current || editing) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.content}>
        <Text role="strong">Your Instagram</Text>
        {current ? null : <Text role="small" tone="muted">{ADD_LINE}</Text>}
        {/* The @ is fixed (MESITA-5301): a typed or pasted "@" is dropped. */}
        <Field
          label="Instagram username"
          prefix="@"
          placeholder="username"
          value={handle}
          onChangeText={(v) => setHandle(v.replace(/^\s*@/, ""))}
          autoCapitalize="none"
          autoCorrect={false}
        />
        {current ? <Text role="caption" tone="muted">{`A new handle starts Not verified. @${current} is removed.`}</Text> : null}
        {said ? <Text role="small">{said}</Text> : null}
        <Button label={busy ? "Saving…" : current ? "Save" : "Continue"} busy={busy} disabled={handle.trim().length < 1} onPress={save} />
        {current ? (
          <View style={styles.pair}>
            <Button label="Cancel" kind="quiet" onPress={() => setEditing(false)} />
            <Button label="Remove" kind="danger" onPress={remove} />
          </View>
        ) : null}
        <Text role="caption" tone="muted">We never ask for your Instagram password.</Text>
      </ScrollView>
    );
  }

  const live = channel.data?.channel === "dm";
  const problemLine =
    problem === "wrong_account"
      ? `That message came from a different account. Send the code from @${current}, or edit your handle.`
      : problem === "expired"
        ? "That code expired. Get a new one to try again."
        : problem === "failed"
          ? "Couldn't get a code. Try again."
          : null;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      <Text role="strong">Your Instagram</Text>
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
            accessibilityLabel={`Your code ${claim.code}, tap to copy`}
            onPress={() => {
              setSent(true);
              void Share.share({ message: claim.code }).catch(() => setSaid("Couldn't copy. Type it in instead."));
            }}
            style={styles.code}
          >
            <Text role="title">{claim.code}</Text>
          </Pressable>
          <Text role="caption" tone="muted">{`Paste it in a message to @${claim.account}, from @${claim.handle}. It works once and lasts 15 minutes.`}</Text>
          <Button
            label="Send my code on Instagram"
            onPress={() => {
              setSent(true);
              if (claim.link) void Linking.openURL(claim.link);
            }}
          />
          {sent && problem !== "wrong_account" ? <Text role="caption" tone="muted">Waiting for your message…</Text> : null}
        </>
      ) : !proved ? (
        <>
          {live ? <Button label="Verify" busy={busy} onPress={start} /> : null}
          {channel.data?.channel === "off" ? <Text role="caption" tone="muted">{"Verification isn't available yet. Your handle is saved."}</Text> : null}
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
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const line = INSTAGRAM_PHOTO_LINE[state ?? "not_live"];
  const save = () => {
    setAsking(false);
    setBusy(true);
    saveUsePhoto(true)
      .then((p) => {
        setMyProfile(p);
        Alert.alert("Copying your Instagram photo. It shows in a minute.");
      })
      .catch((e: unknown) =>
        Alert.alert(e instanceof EdgeError && e.code === "photo_too_soon" ? e.message : "Couldn't save. Try again."),
      )
      .finally(() => setBusy(false));
  };
  return (
    <View style={styles.photo} testID="instagram-photo">
      <Button kind="secondary" label={INSTAGRAM_PHOTO_LABEL} busy={busy} onPress={() => !busy && setAsking(true)} />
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
