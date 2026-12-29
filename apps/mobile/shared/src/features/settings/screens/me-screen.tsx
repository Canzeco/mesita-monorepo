import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Image } from "expo-image";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MiniHeader } from "@/components/mini-header";
import { CountBubble } from "@/components/count-bubble";
import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { InstagramWash } from "@/components/instagram-wash";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useCapabilities, useMyProfile, type Profile } from "@/features/auth";
import { useAvatarUpload } from "@/features/identity";
import { useMeNews } from "@/features/notifications";
import { BIDS_KEY, readBids } from "@/features/pay";
import { isOver, reservationStatus, useNow, useReservationHalf } from "@/features/reservations";
import { heldByCurrency, undecidedPurchases, walletQuery } from "@/features/wallet";
import { moneyLabel } from "@/generated/shared/lib/money";
import { features } from "@/lib/app-features";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { businessWebUrl, openOtherApp } from "@/lib/other-app";
import { REFERRALS_OPEN } from "@/lib/referrals-open";
import { buttonHeight, colors, pressedStyle, radius, space } from "@/theme";

import { listTickets } from "../hub";
import i18n from "@/lib/i18n/config";


export type MeState =
  | { kind: "loading" }
  | { kind: "error"; message: string; offline: boolean; requestId: string | null }
  | { kind: "profile"; profile: Profile; lastUpdated: number | null };

type MeNav = {
  /** The Reservations page (MESITA-6959). */
  onReservations: () => void;
  onProfile: () => void;
  onInstagram: () => void;
  onNotifications: () => void;
  onTickets: () => void;
  /** Payment methods: Mesita Mini, whose Pay page holds only its three doors. */
  onMethod: () => void;
  onSaved: () => void;
  onSettings: () => void;
  onPartners: () => void;
  onFeedback: () => void;
  /** Business: Mesita Business's own page, business.mesita.ai, never the
   *  guest web inside the app (Pato, MESITA-8073). */
  onBusiness: () => void;
  /** Discovery, Home and Search (MESITA-8122): Mesita's one door to them while
   *  they are not in the bar. */
  onDiscovery: () => void;
};

/** A cell opens a page. Labels stay English in every language (glossary). */
type Tile = { key: Exclude<keyof MeNav, "onPartners" | "onDiscovery">; label: string; icon: IconName };

/** THE GRID IS NINE CELLS, THREE BY THREE (Pato, MESITA-7145: Feedback is the
 *  ninth, "visible, not hidden in Settings"; eight in pairs before it). Plan
 *  left with Mesita One (MESITA_ONE_ON); Phone is how
 *  a guest signs in, never a cell or a Profile row (MESITA-7216).
 *  Referrals is the one box under the grid. */
const ME_TILES: readonly Tile[] = [
  { key: "onProfile", get label() { return i18n.t("settings.label.profile"); }, icon: "user" },
  { key: "onInstagram", label: "Instagram", icon: "instagram" },
  { key: "onSaved", get label() { return i18n.t("app.label.liked"); }, icon: "heart" },
  { key: "onReservations", get label() { return i18n.t("settings.label.reservations"); }, icon: "calendar-check" },
  { key: "onTickets", get label() { return i18n.t("app.label.tickets"); }, icon: "ticket" },
  { key: "onMethod", get label() { return i18n.t("pay.label.paymentMethods"); }, icon: "wallet" },
  { key: "onNotifications", get label() { return i18n.t("settings.label.notifications"); }, icon: "bell" },
  { key: "onBusiness", get label() { return i18n.t("settings.label.business"); }, icon: "store" },
  { key: "onFeedback", get label() { return i18n.t("settings.label.feedback"); }, icon: "message-square" },
  { key: "onSettings", get label() { return i18n.t("settings.label.settings"); }, icon: "settings" },
];

/** MESITA MINI'S SIX CELLS, TWO ROWS OF THREE (Pato, 2026-12-27, MESITA-8094:
 *  "mueve método arriba a la derecha ... deja notifications, reservations,
 *  settings"; "quita feedback de ahí"; the cell says Method, "no le pongas
 *  payment method"). Mesita's own grid above does not change. */
const MINI_TILES: readonly Tile[] = [
  { key: "onProfile", get label() { return i18n.t("settings.label.profile"); }, icon: "user" },
  { key: "onInstagram", label: "Instagram", icon: "instagram" },
  { key: "onMethod", get label() { return i18n.t("pay.method.title"); }, icon: "card" },
  { key: "onNotifications", get label() { return i18n.t("settings.label.notifications"); }, icon: "bell" },
  { key: "onReservations", get label() { return i18n.t("settings.label.reservations"); }, icon: "calendar-check" },
  { key: "onSettings", get label() { return i18n.t("settings.label.settings"); }, icon: "settings" },
];

/** A cell's signals (components/count-bubble.tsx): what is new, red; and what
 *  is simply there, quiet words. */
type Signal = { fresh?: number; note?: string | null };
type Signals = Partial<Record<keyof MeNav, Signal>>;

/** What the screen reader says for a cell: its name, then its signals
 *  ("Reservations, 1 unseen, 2 upcoming"). The drawn ones are not read. */
function spokenTile(tile: Tile, signal: Signal | undefined, t: ReturnType<typeof useT>): string {
  const fresh = signal?.fresh ? t("me.spoken.unseen", { count: signal.fresh }) : null;
  return [tile.label, fresh, signal?.note].filter(Boolean).join(", ");
}

/** Mesita Mini knows no place the guest did not add and sells no other app (MESITA-8063). */
const NOT_IN_MINI = ["onSaved", "onBusiness", "onPartners"] as const;

/** Me: the identity card, the nine cells, then the Referrals box while
 *  Referrals is open (lib/referrals-open.ts). */
export function MeScreen({ nav }: {
  nav: Omit<MeNav, "onBusiness" | "onSaved" | "onPartners" | "onMethod" | "onTickets" | "onFeedback" | "onDiscovery"> & Partial<Pick<MeNav, "onDiscovery" | "onSaved" | "onPartners" | "onMethod" | "onTickets" | "onFeedback">>;
}) {
  const profile = useMyProfile();
  const copy = useErrorCopy(profile.error);
  const t = useT();
  const now = useNow();
  const news = useMeNews(true);
  // A PRODUCT THAT IS OFF KEEPS WHAT THE GUEST HOLDS (MESITA-7724):
  // Reservations stays. With Payments off, Tickets is there only while a bill,
  // a bid or a purchase of credits (MESITA-7728) is in flight, and one line,
  // which opens nothing, says the credits.
  const paymentsOn = useCapabilities().payments;
  // The dark header, on each of the four tabs (MESITA-8094, MESITA-8122): it pads the
  // status bar, so the page does not. No Method chip here: it is a cell below.
  const band = features.discoveryInBar ? undefined : <MiniHeader />;
  const tables = useReservationHalf("upcoming");
  // The newest page of visits; only a visit Tickets shows counts
  // (applied in listTickets, MESITA-6292).
  const tickets = useQuery({ queryKey: ["tickets"], queryFn: ({ signal }) => listTickets(signal) });
  const bids = useQuery({ queryKey: [...BIDS_KEY, null, null], queryFn: ({ signal }) => readBids(null, signal), enabled: !paymentsOn && features.bids });
  const held = useQuery({ ...walletQuery(heldByCurrency), enabled: !paymentsOn });
  const buying = useQuery({ ...walletQuery(undecidedPurchases), enabled: !paymentsOn });
  const state = (): MeState => {
    if (profile.data) return { kind: "profile", profile: profile.data, lastUpdated: profile.isError ? profile.dataUpdatedAt : null };
    if (profile.fetchStatus === "paused") return { kind: "error", message: "", offline: true, requestId: null };
    return profile.isError ? { kind: "error", ...copy } : { kind: "loading" };
  };

  // THE CELLS SHOW THEIR STATE, ONE DESIGN (MESITA-7256): red counts news not
  // opened yet, cleared by the cell's own page; grey words say what is there.
  // A read not landed yet, or failed, leaves its cell plain.
  const ahead = tables.data?.filter((row) => !isOver(reservationStatus(row, now).key)).length ?? 0;
  const open = tickets.data?.filter((row) => row.state.key === "in_progress").length ?? 0;
  const signals: Signals = {
    onNotifications: { fresh: news.notifications },
    onReservations: { fresh: news.reservations, note: ahead > 0 ? t("me.signal.upcoming", { count: ahead }) : null },
    onTickets: { fresh: news.tickets, note: open > 0 ? t("me.spoken.open", { count: open }) : null },
  };
  const inFlight = open > 0 || (bids.data?.bids.some((b) => b.status === "live") ?? false) || (buying.data ?? 0) > 0;
  const hidden: (keyof MeNav)[] = [...(features.discovery ? [] : NOT_IN_MINI), ...(nav.onMethod && paymentsOn ? [] : ["onMethod" as const]), ...(paymentsOn ? [] : [...(inFlight ? [] : ["onTickets" as const]), "onPartners" as const])];
  const credits = paymentsOn ? null : (held.data ?? []).filter((c) => c.cents > 0).map((c) => moneyLabel(c.cents, c.currency)).join(" · ") || null;

  const onBusiness = () => void openOtherApp("/business/places", businessWebUrl("/business/places"));
  return <MeView state={state()} nav={{ ...nav, onBusiness }} signals={signals} hidden={hidden} credits={credits} band={band} onRetry={() => void profile.refetch()} />;
}

export function MeView({
  state,
  nav,
  signals = {},
  hidden = [],
  credits = null,
  band,
  onRetry,
}: {
  state: MeState;
  nav?: Partial<MeNav>;
  signals?: Signals;
  /** The doors of a product Mesita switched off (MESITA-7700): not drawn. */
  hidden?: readonly (keyof MeNav)[];
  /** The credits held while Payments is off (MESITA-7724), read only. */
  credits?: string | null;
  band?: ReactNode;
  onRetry?: () => void;
}) {
  const t = useT();
  const insets = useSafeAreaInsets();
  const addPhoto = useAvatarUpload();
  const name = state.kind === "profile" ? state.profile.firstName?.trim() || state.profile.fullName?.trim() || t("me.identity.memberFallback") : "";
  const handle = state.kind === "profile" ? state.profile.instagramHandle?.trim() ?? "" : "";
  const page = (
    <ScrollView style={[styles.page, band ? null : { paddingTop: insets.top }]} contentContainerStyle={styles.content}>
      {state.kind === "loading" ? <Skeleton style={styles.loading} /> : null}
      {state.kind === "error" ? (
        <ErrorState message={state.message} offline={state.offline} requestId={state.requestId} onRetry={onRetry ?? (() => undefined)} />
      ) : null}
      {state.kind === "profile" ? (
        <>
          {/* THE IDENTITY CARD, PATO'S SKETCH (MESITA-7152: "name and insta,
              image centered"): a big round photo, then the name and Instagram
              as two rows of one size. White, no wine. Three doors: the photo
              opens the picker, the name Profile, the handle Instagram. */}
          <View style={styles.hero}>
            {/* THE PHOTO IS A DOOR TOO (MESITA-5382): one tap opens the native
                picker. The picked photo shows at once; a failure puts the old
                one back. No photo shows the name's initial, never a ghost. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={addPhoto.uploading ? t("settings.label.addingYourPhoto") : t("settings.label.changeProfilePhoto")}
              disabled={addPhoto.uploading}
              onPress={() => void addPhoto.open()}
              style={({ pressed }) => [styles.avatarButton, pressed && pressedStyle]}
            >
              {addPhoto.previewUrl ?? state.profile.avatarUrl ? (
                <Image source={addPhoto.previewUrl ?? state.profile.avatarUrl} style={styles.avatar} contentFit="cover" />
              ) : (
                <View style={[styles.avatar, styles.avatarEmpty]}>
                  <Text role="hero" tone="muted">{name.charAt(0).toUpperCase()}</Text>
                </View>
              )}
              {addPhoto.uploading ? (
                <View style={styles.avatarScrim}>
                  <ActivityIndicator size="small" color={colors.onInk} />
                </View>
              ) : null}
              <View style={styles.avatarBadge}>
                <Icon strokeWidth={2.25} name="camera" size={16} color={colors.onInk} />
              </View>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t("settings.label.profile2", { name })}
              onPress={nav?.onProfile}
              style={({ pressed }) => [styles.heroRow, pressed && pressedStyle]}
            >
              <Text role="strong" numberOfLines={1} style={styles.shrink}>{name}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={handle ? t("settings.label.instagram", { handle }) : t("settings.label.connectInstagram")}
              onPress={nav?.onInstagram}
              style={({ pressed }) => [styles.heroRow, !handle && styles.connect, pressed && pressedStyle]}
            >
              {/* Nothing connected: Instagram's own colors ask for it (Pato,
                  MESITA-7393); a handle goes back to grey. */}
              {handle ? null : <InstagramWash />}
              <Icon strokeWidth={2.25} name="instagram" size={18} color={handle ? colors.ink : colors.onInk} />
              <Text role="strong" tone={handle ? "ink" : "onInk"} numberOfLines={1} style={styles.shrink}>
                {handle ? `@${handle}` : t("settings.label.connectInstagram")}
              </Text>
              {/* Verified (✓) or Not verified (grey ?), MESITA-5296/5341. */}
              {handle ? <InstagramMark verified={state.profile.instagramProvedAt != null} /> : null}
            </Pressable>
          </View>
          {/* DISCOVERY'S ONE DOOR (Pato, 2026-12-28, MESITA-8122: "simply hide
              it. The only way to enter there is inside Me"; the button "must
              have Home and Search"). Over the cells, so nobody has to scroll
              to it. */}
          {nav?.onDiscovery ? (
            <Pressable testID="me-discovery" accessibilityRole="button" onPress={nav.onDiscovery} style={({ pressed }) => [styles.card, pressed && pressedStyle]}>
              <View style={styles.cardText}>
                <Text role="title" tone="ink">Discovery</Text>
                <Text role="label" tone="muted">{`${t("app.label.home")} · ${t("app.label.search")}`}</Text>
              </View>
              <View style={styles.go}>
                <Icon strokeWidth={2.25} name="arrow-right" size={18} color={colors.onInk} />
              </View>
            </Pressable>
          ) : null}
          <View style={styles.grid}>
            {(features.discovery ? ME_TILES : MINI_TILES).filter((tile) => !hidden.includes(tile.key)).map((tile) => {
              const signal = signals[tile.key];
              return (
                <Pressable
                  key={tile.label}
                  testID={`me-tile-${tile.label}`}
                  accessibilityRole="button"
                  accessibilityLabel={spokenTile(tile, signal, t)}
                  onPress={nav?.[tile.key]}
                  style={({ pressed }) => [styles.tile, pressed && pressedStyle]}
                >
                  <Icon strokeWidth={2} name={tile.icon} size={20} />
                  <Text role="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.tileLabel}>{tile.label}</Text>
                  {signal?.note ? <Text role="meta" tone="muted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.note}>{signal.note}</Text> : null}
                  {signal?.fresh ? (
                    <View style={styles.bubble}>
                      <CountBubble count={signal.fresh} />
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          {credits ? (
            <View testID="me-credits" accessible style={styles.card}>
              <View style={styles.cardText}>
                <Text role="label" tone="muted">{t("tickets.look.yourCredits")}</Text>
                <Text role="title" tone="ink">{credits}</Text>
              </View>
            </View>
          ) : null}
          {/* REFERRALS, ONE BOX THE TOP CARD'S SIZE (MESITA-6716, Pato:
              "in a box the same size than the header"): white since
              MESITA-6968, the 50% big. */}
          {REFERRALS_OPEN && !hidden.includes("onPartners") ? (
            <Pressable
              testID="me-referrals"
              accessibilityRole="button"
              accessibilityLabel={t("settings.label.referrals50", { earn: t("mePartners.earn") })}
              onPress={nav?.onPartners}
              style={({ pressed }) => [styles.card, pressed && pressedStyle]}
            >
              <View style={styles.cardText}>
                <Text role="label" tone="muted">{t("settings.label.referrals")}</Text>
                <Text role="title" tone="ink" style={styles.earn}>{t("mePartners.earn")} 50%</Text>
              </View>
              <View style={styles.go}>
                <Icon strokeWidth={2.25} name="arrow-right" size={18} color={colors.onInk} />
              </View>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
  return band ? <View style={styles.page}>{band}{page}</View> : page;
}

/** The photo, a large circle. */
const AVATAR = 112;

const styles = StyleSheet.create({
  /** White ground (MESITA-6332): the tiles' hairlines carry the structure. */
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xl },
  loading: { height: 264, borderRadius: radius.panel },
  /** White with a hairline, everything centred (MESITA-7152). */
  hero: {
    alignItems: "center",
    gap: space.sm,
    padding: space.lg,
    borderRadius: radius.panel,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.paper,
  },
  avatarButton: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, marginBottom: space.sm },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2, overflow: "hidden" },
  avatarEmpty: { backgroundColor: colors.fill, alignItems: "center", justifyContent: "center" },
  avatarScrim: {
    ...StyleSheet.absoluteFill,
    borderRadius: AVATAR / 2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.scrim,
  },
  /** The camera badge says the photo is a button (the web's MESITA-4345). */
  avatarBadge: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 34,
    height: 34,
    borderRadius: radius.full,
    backgroundColor: colors.ink,
    borderWidth: 3,
    borderColor: colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  /** The name and Instagram: one size, full width. */
  heroRow: { alignSelf: "stretch", minHeight: buttonHeight.main, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.xl, backgroundColor: colors.fill },
  /** The wash's purple shows until it is measured. */
  connect: { backgroundColor: colors.instagramPurple, overflow: "hidden" },
  shrink: { flexShrink: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  /** A third of the row: the glyph over its word, a hairline, no shadow. */
  tile: {
    flexGrow: 1,
    flexBasis: "30%",
    minHeight: 92,
    backgroundColor: colors.paper,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    paddingHorizontal: space.xs,
    paddingVertical: space.md,
  },
  /** Referrals under the grid (MESITA-6716): the top card's
   *  corners, white with a hairline and a wine arrow (MESITA-6968). */
  card: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 92, paddingHorizontal: space.lg, borderRadius: radius.panel, backgroundColor: colors.paper, borderWidth: 1, borderColor: colors.border },
  cardText: { flex: 1, gap: 2 },
  earn: { letterSpacing: -0.6 },
  go: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.wine, alignItems: "center", justifyContent: "center" },
  tileLabel: { color: colors.ink },
  /** Under the word, out of the way of it: every cell's word stays level. */
  note: { position: "absolute", bottom: 7, left: 4, right: 4, textAlign: "center" },
  /** On the cell's corner. */
  bubble: { position: "absolute", top: 4, right: 4 },
});
