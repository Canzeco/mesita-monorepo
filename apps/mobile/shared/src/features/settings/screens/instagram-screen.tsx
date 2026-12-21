import { useQuery } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Pressable, StyleSheet, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { Button } from "@/components/button";
import { Icon, type IconName } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { InstagramWash } from "@/components/instagram-wash";
import { SettingsGroup } from "@/components/settings-row";
import { Spinner } from "@/components/spinner";
import { Field } from "@/components/field";
import { Text } from "@/components/text";
import { rereadMyProfile, setMyProfile, useMyProfile, useSession, type Profile } from "@/features/auth";
import { saveUsePhoto } from "@/features/identity";
import { EdgeError } from "@/lib/edge";
import { openExternal } from "@/lib/open-external";
import { InstagramPhotoAsk } from "../components/instagram-photo-ask";
import { buttonHeight, colors, pressedStyle, radius, space } from "@/theme";

import { disconnectInstagram, instagramChannel, instagramDmStatus, setInstagramHandle, startInstagramDm, type InstagramClaim } from "../hub";
import { useT } from "@/lib/i18n/useT";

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
      { text: t("app.label.cancel"), style: "cancel" },
      {
        text: t("app.label.remove"),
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
      <FormScroll style={styles.page} contentContainerStyle={styles.content}>
        <Hero title={current ? `@${current}` : t("me.onboarding.instagramTitle")}>
          {current ? null : <Text role="small" tone="muted" style={styles.center}>{t("me.instagram.why")}</Text>}
        </Hero>
        <SettingsGroup onPaper inset>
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
            <Button label={busy ? t("app.label.saving") : current ? t("settings.label.save") : t("settings.label.continue")} busy={busy} disabled={handle.trim().length < 1} onPress={save} />
            {current ? (
              <View style={styles.pair}>
                <View style={styles.half}>
                  <Button label={t("app.label.cancel")} kind="grey" onPress={() => setEditing(false)} />
                </View>
                <View style={styles.half}>
                  <Button label={t("app.label.remove")} kind="grey" busy={removing} onPress={remove} />
                </View>
              </View>
            ) : null}
          </View>
        </SettingsGroup>
        <Text role="small" tone="muted" style={styles.under}>{t("me.instagram.noPassword")}</Text>
      </FormScroll>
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

  // ME › INSTAGRAM (Pato, MESITA-7390): a card in Instagram's own gradient
  // (the logo, the state as a white tag, "Your Instagram", the handle big),
  // one card of rows (Change handle · Use my Instagram photo with its state ·
  // Remove Instagram, red), then a quiet line; verifying follows.
  const photo = profile && !profile.socialLock ? profile : null;
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.content}>
      <View style={styles.hue}>
        <InstagramWash />
        <View style={styles.hueTop}>
          <Icon name="instagram" size={34} strokeWidth={2} color={colors.onInk} />
          <View style={styles.tag}>
            <InstagramMark verified={proved} />
            <Text role="button">{t(proved ? "me.instagram.markVerified" : "me.instagram.markNotVerified")}</Text>
          </View>
        </View>
        <View style={styles.hueWords}>
          <Text role="small" tone="onInk">{t("settings.label.yourInstagram")}</Text>
          <Text role="title" tone="onInk" numberOfLines={1} adjustsFontSizeToFit>{`@${current}`}</Text>
        </View>
      </View>
      <View style={styles.card}>
        <Row icon="pencil" label={t("settings.label.changeHandle")} onPress={() => setEditing(true)} />
        {photo ? <PhotoRow handle={photo.instagramHandle ?? ""} state={photo.instagramPhotoState} /> : null}
        <Row icon="trash-2" label={t("settings.label.removeInstagram")} danger busy={removing} onPress={remove} />
      </View>
      {/* Why Mesita asks for it (Pato, MESITA-7402). */}
      <View style={styles.why}>
        <Text role="label" accessibilityRole="header">{t("me.instagram.whyTitle")}</Text>
        <Text role="small" tone="muted">{t("me.instagram.why")}</Text>
      </View>
      {!proved && channel.data?.channel === "off" ? (
        <View style={styles.note}>
          <Icon name="clock" size={18} strokeWidth={2} color={colors.muted} />
          <Text role="small" tone="muted" style={styles.noteWords}>{t("me.instagram.verifyOff")}</Text>
        </View>
      ) : null}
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
            label={t("settings.label.sendMyCodeOnInstagram")}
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
          {live ? <Button label={t("settings.label.verify")} busy={busy} onPress={start} /> : null}
        </>
      ) : null}
      {problemLine ? <Text role="small" tone="danger" style={styles.under}>{problemLine}</Text> : null}
      {said ? <Text role="small" tone="muted" style={styles.under}>{said}</Text> : null}
    </FormScroll>
  );
}

/** The page's centred top: the Instagram mark in a circle of its own
 *  gradient (Pato, MESITA-7393), the title large, then what sits under it. */
function Hero({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={styles.hero}>
      <View style={styles.circle}>
        <InstagramWash />
        <Icon name="instagram" size={32} strokeWidth={2} color={colors.onInk} />
      </View>
      <Text role="title" numberOfLines={1} style={styles.center}>{title}</Text>
      {children}
    </View>
  );
}

/** The photo yes as one row (MESITA-5301, MESITA-6959), the web's
 *  PhotoButton: each tap says yes again; the server copies it at the next DM
 *  check. A tap asks first, and the server takes one yes an hour
 *  (MESITA-5342). Under its words, the catalogs' me.instagram.photoLine, one
 *  per state the server sends (MESITA-5941); "off" has none. */
function PhotoRow({ handle, state }: { handle: string; state: Profile["instagramPhotoState"] }) {
  const t = useT();
  const shown = state ?? "not_live";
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
      <Row icon="image-plus" label={t("me.instagram.useButton")} line={shown === "off" ? undefined : t(`me.instagram.photoLine.${shown}`)} busy={busy} onPress={() => !busy && setAsking(true)} />
      <InstagramPhotoAsk handle={handle} open={asking} onConfirm={save} onCancel={() => setAsking(false)} />
    </View>
  );
}

/** One row of the white card: an icon, the words over an optional quiet line,
 *  a chevron (red and no chevron for Remove). */
function Row(props: { icon: IconName; label: string; line?: string; danger?: boolean; busy?: boolean; onPress: () => void }) {
  const { icon, label, line, danger = false, busy = false, onPress } = props;
  const tint = danger ? colors.danger : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={line ? `${label}. ${line}` : label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && pressedStyle]}
    >
      <Icon name={icon} size={20} strokeWidth={2} color={tint} />
      <View style={styles.rowWords}>
        <Text role="label" tone={danger ? "danger" : "ink"}>{label}</Text>
        {line ? <Text role="caption" tone="muted">{line}</Text> : null}
      </View>
      {busy ? <Spinner /> : danger ? null : <Icon strokeWidth={2.25} name="chevron-right" size={16} color={colors.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // White, as every web Me page was (MESITA-4000).
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg },
  hero: { alignItems: "center", gap: space.sm, paddingTop: space.md },
  circle: { width: 80, height: 80, borderRadius: radius.full, overflow: "hidden", backgroundColor: colors.instagramPurple, alignItems: "center", justifyContent: "center", marginBottom: space.xs },
  stack: { gap: space.md },
  // Instagram's gradient; its purple shows until the wash is measured.
  hue: { backgroundColor: colors.instagramPurple, borderRadius: radius["3xl"], padding: space.xl, gap: space.xxl, overflow: "hidden" },
  hueTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  // Clear of the orange corner, where white words would fade.
  hueWords: { gap: 4, maxWidth: "78%" },
  tag: { minHeight: buttonHeight.small, flexDirection: "row", alignItems: "center", gap: space.sm, paddingLeft: space.sm, paddingRight: space.md, borderRadius: radius.full, backgroundColor: colors.paper },
  card: { borderWidth: 1, borderColor: colors.border, borderRadius: radius["2xl"], overflow: "hidden" },
  row: { minHeight: 60, flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowWords: { flex: 1, minWidth: 0 },
  why: { gap: space.xs, paddingHorizontal: space.xs },
  note: { flexDirection: "row", alignItems: "flex-start", gap: space.sm, paddingHorizontal: space.xs },
  noteWords: { flex: 1, minWidth: 0 },
  code: { minHeight: buttonHeight.main, flexDirection: "row", gap: space.sm, borderRadius: radius.xl, backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  waiting: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm },
  center: { textAlign: "center" },
  under: { paddingHorizontal: space.xs },
  pair: { flexDirection: "row", gap: space.sm },
  half: { flex: 1 },
});
