import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Icon, type IconName } from "@/components/icon";
import { InstagramMark } from "@/components/instagram-mark";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { useGate, useMyProfile, type Profile } from "@/features/auth";
import { useAvatarUpload } from "@/features/identity";
import { useUnseenCount } from "@/features/notifications";
import { useErrorCopy } from "@/lib/error-copy";
import { useT } from "@/lib/i18n/useT";
import { colors, pressedStyle, radius, space } from "@/theme";

import { listTickets } from "../hub";

export type MeState =
  | { kind: "anonymous" }
  | { kind: "loading" }
  | { kind: "error"; message: string; offline: boolean; requestId: string | null }
  | { kind: "profile"; profile: Profile; lastUpdated: number | null };

export type MeNav = {
  /** Me › Bookings (MESITA-6688: it left the bar). */
  onBookings: () => void;
  onProfile: () => void;
  onPlan: () => void;
  onInstagram: () => void;
  onPhone: () => void;
  onNotifications: () => void;
  onTickets: () => void;
  onSaved: () => void;
  onSettings: () => void;
  onPartners: () => void;
  /** Switch to Business: the app's own Business side (docs/mobile-app/business-side.md). */
  onBusiness: () => void;
};

/** A cell opens a page. Labels stay English in every language (glossary). */
type Tile = { key: Exclude<keyof MeNav, "onBusiness" | "onPartners">; label: string; icon: IconName };

/** THE GRID IS NINE CELLS: Bookings (MESITA-6688), then MESITA-6331's eight in
 *  pairs. Referrals and Switch to Business are the two cards under it
 *  (MESITA-6520).
 *  Welcome is gone (MESITA-6212), so its cell and list are too;
 *  Method left Me (Pay, and Buy when a card is saved, still open it);
 *  Referrals is the referral program. */
export const ME_TILES: readonly Tile[] = [
  // FOUR TABS (Pato, 2026-12-11, MESITA-6688): Bookings left the bar and
  // leads the grid, a plain cell like the rest.
  { key: "onBookings", label: "Bookings", icon: "calendar-check" },
  { key: "onProfile", label: "Profile", icon: "user" },
  { key: "onPlan", label: "Plan", icon: "gem" },
  { key: "onInstagram", label: "Instagram", icon: "instagram" },
  { key: "onPhone", label: "Phone", icon: "phone" },
  { key: "onNotifications", label: "Notifications", icon: "bell" },
  { key: "onTickets", label: "Tickets", icon: "ticket" },
  { key: "onSaved", label: "Liked", icon: "heart" },
  { key: "onSettings", label: "Settings", icon: "settings" },
];

/** What the screen reader says for a cell: its name, then what its badge
 *  shows ("Notifications, 3 unseen"; "Tickets, 2 open"). The drawn badge is
 *  not read. */
function spokenTile(tile: Tile, count: number, t: ReturnType<typeof useT>): string {
  if (count <= 0) return tile.label;
  switch (tile.key) {
    case "onNotifications":
      return `${tile.label}, ${t("me.spoken.unseen", { count })}`;
    case "onTickets":
      return `${tile.label}, ${t("me.spoken.open", { count })}`;
    default:
      return `${tile.label}, ${count}`;
  }
}

/** Me: the ink card, the eight cells, then the Referrals and Business cards. Signed out, the tab is Sign. */
export function MeScreen({ signIn, nav }: { signIn: ReactNode; nav: MeNav }) {
  const member = useGate().member;
  const profile = useMyProfile();
  const copy = useErrorCopy(profile.error);
  const unseen = useUnseenCount(member);
  // The newest page of visits; only a visit Tickets shows counts (the web's
  // isTicketVisit, applied in listTickets, MESITA-6292).
  const tickets = useQuery({ queryKey: ["tickets"], queryFn: ({ signal }) => listTickets(signal), enabled: member });
  const state = (): MeState => {
    if (!member) return { kind: "anonymous" };
    if (profile.data) return { kind: "profile", profile: profile.data, lastUpdated: profile.isError ? profile.dataUpdatedAt : null };
    if (profile.fetchStatus === "paused") return { kind: "error", message: "", offline: true, requestId: null };
    return profile.isError ? { kind: "error", ...copy } : { kind: "loading" };
  };

  // THE BOXES SHOW THEIR STATE (the web's MESITA-3885): a number where
  // something waits for the guest. Notifications: unseen; Tickets: open
  // bills. A read not landed yet, or failed, leaves its box plain.
  const badges: Partial<Record<keyof MeNav, number>> = {
    onNotifications: unseen,
    onTickets: tickets.data?.filter((t) => t.state.key === "in_progress").length ?? 0,
  };

  return <MeView state={state()} signIn={signIn} nav={nav} badges={badges} onRetry={() => void profile.refetch()} />;
}

export function MeView({
  state,
  signIn,
  nav,
  badges = {},
  onRetry,
}: {
  state: MeState;
  signIn: ReactNode;
  nav?: Partial<MeNav>;
  badges?: Partial<Record<keyof MeNav, number>>;
  onRetry?: () => void;
}) {
  const t = useT();
  const addPhoto = useAvatarUpload();
  if (state.kind === "anonymous") return signIn;
  const name = state.kind === "profile" ? state.profile.firstName?.trim() || state.profile.fullName?.trim() || t("me.identity.memberFallback") : "";
  const handle = state.kind === "profile" ? state.profile.instagramHandle?.trim() ?? "" : "";
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {state.kind === "loading" ? <Skeleton style={styles.loading} /> : null}
      {state.kind === "error" ? (
        <ErrorState message={state.message} offline={state.offline} requestId={state.requestId} onRetry={onRetry ?? (() => undefined)} />
      ) : null}
      {state.kind === "profile" ? (
        <>
          {/* THE INK CARD (MESITA-6332, Pato 2026-12-07: "better colors and
              background"; he picked Ink card): photo left, name and handle
              beside it, on the VIP black. Three doors, each its own target:
              the photo opens the picker, the name opens Profile, the handle
              opens Instagram. */}
          <View style={styles.hero}>
            {/* THE PHOTO IS A DOOR TOO (MESITA-5382): one tap opens the native
                picker. The picked photo shows at once; a failure puts the old
                one back. No photo shows the name's initial, never a ghost. */}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={addPhoto.uploading ? "Adding your photo" : "Change profile photo"}
              disabled={addPhoto.uploading}
              onPress={() => void addPhoto.open()}
              style={({ pressed }) => [styles.avatarButton, pressed && pressedStyle]}
            >
              {addPhoto.previewUrl ?? state.profile.avatarUrl ? (
                <Image source={addPhoto.previewUrl ?? state.profile.avatarUrl} style={styles.avatar} contentFit="cover" />
              ) : (
                <View style={[styles.avatar, styles.avatarEmpty]}>
                  <Text role="title" tone="onInk">{name.charAt(0).toUpperCase()}</Text>
                </View>
              )}
              {addPhoto.uploading ? (
                <View style={styles.avatarScrim}>
                  <ActivityIndicator size="small" color={colors.onInk} />
                </View>
              ) : null}
              <View style={styles.avatarBadge}>
                <Icon strokeWidth={2.25} name="camera" size={12} color={colors.ink} />
              </View>
            </Pressable>
            <View style={styles.heroText}>
              {/* The name opens Profile (the web's IdentityCard, MESITA-6292). */}
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={`Profile: ${name}`}
                onPress={nav?.onProfile}
                style={({ pressed }) => [styles.heroName, pressed && pressedStyle]}
              >
                <Text role="title" tone="onInk" numberOfLines={1} style={styles.shrink}>{name}</Text>
                <Icon strokeWidth={2.25} name="chevron-right" size={18} color={colors.onInkSoft} />
              </Pressable>
              {/* INSTAGRAM UNDER THE NAME (MESITA-5223): the guest's own
                  handle or Connect Instagram; it opens Instagram. */}
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={handle ? `Instagram: @${handle}` : "Connect Instagram"}
                onPress={nav?.onInstagram}
                style={({ pressed }) => [styles.heroHandle, pressed && pressedStyle]}
              >
                <Icon strokeWidth={2.25} name="instagram" size={14} color={colors.onInkSoft} />
                <Text role="small" tone="onInkSoft" numberOfLines={1} style={styles.shrink}>
                  {handle ? `@${handle}` : "Connect Instagram"}
                </Text>
                {/* Verified (✓) or Not verified (grey ?), MESITA-5296/5341, drawn for the black ground. */}
                {handle ? <InstagramMark verified={state.profile.instagramProvedAt != null} onDark /> : null}
              </Pressable>
            </View>
          </View>
          <View style={styles.grid}>
            {ME_TILES.map((tile) => {
              const count = badges[tile.key] ?? 0;
              return (
                <Pressable
                  key={tile.label}
                  testID={`me-tile-${tile.label}`}
                  accessibilityRole="button"
                  accessibilityLabel={spokenTile(tile, count, t)}
                  onPress={nav?.[tile.key]}
                  style={({ pressed }) => [styles.tile, pressed && pressedStyle]}
                >
                  <View style={styles.chip}>
                    <Icon strokeWidth={2.25} name={tile.icon} size={16} />
                  </View>
                  <Text role="label" numberOfLines={1} style={styles.tileLabel}>{tile.label}</Text>
                  {count > 0 ? (
                    <View style={styles.badge}>
                      <Text role="caption" tone="onInk">{count}</Text>
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          {/* THE TWO CARDS (MESITA-6520, Pato: "both referrals and business
              app must be better boxes"; option B, his "your call"): Referrals
              in Mesita pink with the 50% big (MESITA-6526), then Business on the ink.
              Business opens the app's own Business side over the tabs
              (docs/mobile-app/business-side.md, MESITA-6348), so its mark is the
              swap, not an arrow out. */}
          <Pressable
            testID="me-referrals"
            accessibilityRole="button"
            accessibilityLabel={`Referrals. ${t("mePartners.earn")} 50%`}
            onPress={nav?.onPartners}
            style={({ pressed }) => [styles.card, styles.referrals, pressed && pressedStyle]}
          >
            <View style={styles.cardText}>
              <Text role="label" tone="meReferralsSoft">Referrals</Text>
              <Text role="title" tone="onInk" style={styles.earn}>{t("mePartners.earn")} 50%</Text>
              <Text role="small" tone="meReferralsSoft">{t("me.cards.referralsLine")}</Text>
            </View>
            <View style={styles.go}>
              <Icon strokeWidth={2.25} name="arrow-right" size={18} color={colors.meReferrals} />
            </View>
          </Pressable>
          <Pressable
            testID="me-switch-business"
            accessibilityRole="button"
            accessibilityLabel="Switch to Business"
            onPress={nav?.onBusiness}
            style={({ pressed }) => [styles.card, styles.business, pressed && pressedStyle]}
          >
            <View style={styles.store}>
              <Icon strokeWidth={2} name="store" size={22} color={colors.onInk} />
            </View>
            <View style={styles.cardText}>
              <Text role="strong" tone="onInk" numberOfLines={1}>Mesita Business</Text>
              <Text role="small" tone="onInkSoft" numberOfLines={1}>{t("me.cards.businessLine")}</Text>
            </View>
            <Icon strokeWidth={2.25} name="arrow-left-right" size={18} color={colors.onInkSoft} />
          </Pressable>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  /** White ground (MESITA-6332): the tiles' hairlines carry the structure. */
  page: { flex: 1, backgroundColor: colors.paper },
  content: { padding: space.lg, gap: space.lg, paddingBottom: space.xl },
  loading: { height: 96, borderRadius: radius.panel },
  /** The ink card: photo left, name and handle beside it. */
  hero: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.lg,
    padding: space.lg,
    borderRadius: radius.panel,
    backgroundColor: colors.meHero,
  },
  /** The photo wears a 2 pt brand-pink ring. */
  avatarButton: { width: 68, height: 68, borderRadius: 34, borderWidth: 2, borderColor: colors.brand, alignItems: "center", justifyContent: "center" },
  avatar: { width: 60, height: 60, borderRadius: 30, overflow: "hidden" },
  avatarEmpty: { backgroundColor: colors.meHeroAvatar, alignItems: "center", justifyContent: "center" },
  avatarScrim: {
    position: "absolute",
    top: 2,
    left: 2,
    right: 2,
    bottom: 2,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.scrim,
  },
  /** The camera badge says the photo is a button (the web's MESITA-4345): white on the black. */
  avatarBadge: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.onInk,
    borderWidth: 2,
    borderColor: colors.meHero,
    alignItems: "center",
    justifyContent: "center",
  },
  heroText: { flex: 1, gap: space.xs },
  heroName: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 32 },
  heroHandle: { flexDirection: "row", alignItems: "center", gap: space.sm, minHeight: 28, alignSelf: "flex-start" },
  shrink: { flexShrink: 1 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  /** 48 pt (MESITA-6332, "make the buttons smaller"), border only, no shadow. */
  tile: {
    width: "48%",
    flexGrow: 1,
    flexBasis: "46%",
    minHeight: 48,
    backgroundColor: colors.paper,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
  /** The two cards under the grid (MESITA-6520): full width, panel corners. */
  card: { flexDirection: "row", alignItems: "center", gap: space.md, padding: space.lg, borderRadius: radius.panel },
  referrals: { backgroundColor: colors.meReferrals },
  business: { backgroundColor: colors.meHero },
  cardText: { flex: 1, gap: 2 },
  earn: { letterSpacing: -0.6 },
  go: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.onInk, alignItems: "center", justifyContent: "center" },
  store: { width: 44, height: 44, borderRadius: radius.lg, backgroundColor: colors.meHeroAvatar, alignItems: "center", justifyContent: "center" },
  chip: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: colors.fill,
    alignItems: "center",
    justifyContent: "center",
  },
  tileLabel: { flex: 1 },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
});
