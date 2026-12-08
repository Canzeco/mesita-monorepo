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
import { openExternal } from "@/lib/open-external";
import { colors, pressedStyle, radius, shadow, space } from "@/theme";

import { listTickets } from "../hub";
import { welcomeMissing } from "../welcome";

/** Where the Business app lives (the web's lib/business-url.ts, MESITA-3103,
 *  mirrored locally as place/business-url.ts): Referrals' row opens a
 *  shortcut to it too. */
const BUSINESS_URL = "https://business.mesita.ai";

export type MeState =
  | { kind: "anonymous" }
  | { kind: "loading" }
  | { kind: "error"; message: string; offline: boolean; requestId: string | null }
  | { kind: "profile"; profile: Profile; lastUpdated: number | null };

export type MeNav = {
  onWelcome: () => void;
  onPartners: () => void;
  onProfile: () => void;
  onPhone: () => void;
  onInstagram: () => void;
  onNotifications: () => void;
  onTickets: () => void;
  onMethod: () => void;
  onSaved: () => void;
  onPlan: () => void;
  onSettings: () => void;
};

/** summary is a catalog key (MESITA-5833); label stays English (glossary). */
type Tile = { key: keyof MeNav; label: string; icon: IconName; summary?: string };

/** WELCOME (Genesis C2, MESITA-5748, the web's meHubGrid): a cell of the
 *  grid, first while its three-item list is open, last before Settings once
 *  all three are done. "Welcome" stays English in every language. */
const WELCOME: Tile = { key: "onWelcome", label: "Welcome", icon: "circle-check" };

/** The web's grid (MESITA-5346, Pato 2026-11-30: "Profile Saved / Phone
 *  Instagram / ... so on"); Phone is its own page. No Share. */
const TILES: Tile[] = [
  { key: "onProfile", label: "Profile", icon: "user" },
  { key: "onSaved", label: "Liked", icon: "heart" },
  { key: "onPhone", label: "Phone", icon: "phone" },
  { key: "onInstagram", label: "Instagram", icon: "instagram" },
  { key: "onMethod", label: "Method", icon: "card" },
  { key: "onNotifications", label: "Notifications", icon: "bell" },
  { key: "onTickets", label: "Tickets", icon: "ticket" },
  { key: "onPlan", label: "Plan", icon: "gem" },
];
const SETTINGS: Tile = { key: "onSettings", label: "Settings", icon: "settings" };

/** PARTNERS (Genesis I4, MESITA-5790, the web's ME_HUB_PARTNERS): a row
 *  across both columns, under the pair that holds Instagram, always shown
 *  (MESITA-6268). User-facing name is "Referrals" since MESITA-6295
 *  (2026-12-07); the key, route and internals stay "partners". */
export const PARTNERS: Tile = { key: "onPartners", label: "Referrals", icon: "hand-coins", summary: "mePartners.hubSummary" };

/** The grid in the order this guest sees; with Partners, the row sits
 *  after Instagram's pair so every other row stays a pair (the web's
 *  meHubEntries). */
export function meTiles(welcomeDone: boolean, partners: boolean = false): Tile[] {
  const tiles = welcomeDone ? [...TILES, WELCOME, SETTINGS] : [WELCOME, ...TILES, SETTINGS];
  if (!partners) return tiles;
  const instagram = tiles.findIndex((tile) => tile.key === "onInstagram");
  const at = instagram + 1 + ((instagram + 1) % 2);
  return [...tiles.slice(0, at), PARTNERS, ...tiles.slice(at)];
}

/** What the screen reader says for a cell: its name, then what its badge
 *  shows ("Notifications, 3 unseen"; "Tickets, 2 open"; "Profile, last name
 *  missing"; Welcome's items left or complete). The drawn badge is not read. */
function spokenTile(
  tile: Tile,
  badges: Partial<Record<keyof MeNav, number>>,
  welcomeDone: boolean,
  t: ReturnType<typeof useT>,
): string {
  const count = badges[tile.key] ?? 0;
  if (tile.key === "onWelcome" && welcomeDone) return `${tile.label}, ${t("welcome.complete")}`;
  if (count <= 0) return tile.label;
  switch (tile.key) {
    case "onWelcome":
      return `${tile.label}, ${t("welcome.left", { count })}`;
    case "onNotifications":
      return `${tile.label}, ${t("me.spoken.unseen", { count })}`;
    case "onTickets":
      return `${tile.label}, ${t("me.spoken.open", { count })}`;
    default:
      return `${tile.label}, ${count}`;
  }
}

/** Me: the name and Class, then the web's ten cells. Signed out, the tab is Sign. */
export function MeScreen({ signIn, nav }: { signIn: ReactNode; nav: MeNav }) {
  const member = useGate().member;
  const profile = useMyProfile();
  const copy = useErrorCopy(profile.error);
  const unseen = useUnseenCount(member);
  // The newest page of visits; only a visit Tickets shows counts (the web's
  // isTicketVisit, applied in listTickets, MESITA-6292).
  const tickets = useQuery({ queryKey: ["tickets"], queryFn: ({ signal }) => listTickets(signal), enabled: member });
  // PARTNERS ALWAYS SHOWS (the web's MESITA-6268): while the server's
  // genesis_partners is off its page explains the deal and says it opens soon.
  const partners = true;

  const state = (): MeState => {
    if (!member) return { kind: "anonymous" };
    if (profile.data) return { kind: "profile", profile: profile.data, lastUpdated: profile.isError ? profile.dataUpdatedAt : null };
    if (profile.fetchStatus === "paused") return { kind: "error", message: "", offline: true, requestId: null };
    return profile.isError ? { kind: "error", ...copy } : { kind: "loading" };
  };

  // THE BOXES SHOW THEIR STATE (the web's MESITA-3885): a number where
  // something waits for the guest. Notifications: unseen; Tickets: open
  // bills; Profile: 1 while Last name is empty (reservations need it).
  // A read not landed yet, or failed, leaves its box plain.
  // Welcome: its items still to do (MESITA-5748); none left draws a check.
  const welcomeLeft = profile.data ? welcomeMissing(profile.data) : null;
  const badges: Partial<Record<keyof MeNav, number>> = {
    onNotifications: unseen,
    onTickets: tickets.data?.filter((t) => t.state.key === "in_progress").length ?? 0,
    onWelcome: welcomeLeft ?? 0,
  };

  return <MeView state={state()} signIn={signIn} nav={nav} badges={badges} welcomeDone={welcomeLeft === 0} partners={partners} onRetry={() => void profile.refetch()} />;
}

export function MeView({
  state,
  signIn,
  nav,
  badges = {},
  welcomeDone = false,
  partners = false,
  onRetry,
}: {
  state: MeState;
  signIn: ReactNode;
  nav?: Partial<MeNav>;
  badges?: Partial<Record<keyof MeNav, number>>;
  /** The Welcome list is complete: its cell goes last and wears a check. */
  welcomeDone?: boolean;
  /** The server's Partners program is on: its row joins the grid. */
  partners?: boolean;
  onRetry?: () => void;
}) {
  const t = useT();
  const addPhoto = useAvatarUpload();
  if (state.kind === "anonymous") return signIn;
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.content}>
      {state.kind === "loading" ? <Skeleton style={styles.loading} /> : null}
      {state.kind === "error" ? (
        <ErrorState message={state.message} offline={state.offline} requestId={state.requestId} onRetry={onRetry ?? (() => undefined)} />
      ) : null}
      {state.kind === "profile" ? (
        <>
          <View style={styles.identity}>
            {/* THE PHOTO IS A DOOR TOO (MESITA-5382, the web's IdentityBar/
                EditProfileSheet): one tap opens the native picker. The
                picked photo shows at once; a failure puts the old one back. */}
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
            {/* The name's box opens Profile (the web's IdentityCard, MESITA-6292). */}
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`Profile: ${state.profile.firstName?.trim() || state.profile.fullName?.trim() || t("me.identity.memberFallback")}`}
              onPress={nav?.onProfile}
              style={({ pressed }) => [styles.nameBar, pressed && pressedStyle]}
            >
              <Text role="strong">{state.profile.firstName?.trim() || state.profile.fullName?.trim() || t("me.identity.memberFallback")}</Text>
            </Pressable>
            {/* INSTAGRAM UNDER THE NAME (MESITA-5223), the web's line: the
                guest's own handle or Connect Instagram; it opens Instagram. */}
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={state.profile.instagramHandle?.trim() ? `Instagram: @${state.profile.instagramHandle.trim()}` : "Connect Instagram"}
              onPress={nav?.onInstagram}
              style={({ pressed }) => [styles.instagram, pressed && pressedStyle]}
            >
              <Icon strokeWidth={2.25} name="instagram" size={18} />
              <Text role="label" numberOfLines={1}>
                {state.profile.instagramHandle?.trim() ? `@${state.profile.instagramHandle.trim()}` : "Connect Instagram"}
              </Text>
              {/* Verified (black ✓) or Not verified (grey ?), MESITA-5296/5341. */}
              {state.profile.instagramHandle?.trim() ? <InstagramMark verified={state.profile.instagramProvedAt != null} size="md" /> : null}
            </Pressable>
          </View>
          <View style={styles.grid}>
            {meTiles(welcomeDone, partners).map((tile) => (
              <Pressable
                key={tile.label}
                testID={`me-tile-${tile.label}`}
                accessibilityRole="button"
                accessibilityLabel={spokenTile(tile, badges, welcomeDone, t)}
                onPress={nav?.[tile.key]}
                style={({ pressed }) => [styles.tile, tile.summary ? styles.row : null, pressed && pressedStyle]}
              >
                <View style={styles.chip}>
                  <Icon strokeWidth={2.25} name={tile.icon} size={18} />
                </View>
                {tile.summary ? (
                  <View style={styles.tileLabel}>
                    <Text role="label" numberOfLines={1}>{tile.label}</Text>
                    <Text role="caption" tone="muted" numberOfLines={1}>{tile.summary ? t(tile.summary) : null}</Text>
                  </View>
                ) : (
                  <Text role="label" numberOfLines={1} style={styles.tileLabel}>{tile.label}</Text>
                )}
                {(badges[tile.key] ?? 0) > 0 ? (
                  <View style={styles.badge}>
                    <Text role="caption" tone="onInk">{badges[tile.key]}</Text>
                  </View>
                ) : tile.key === "onWelcome" && welcomeDone ? (
                  <View style={styles.doneBadge} testID="welcome-complete">
                    <Icon name="check" size={12} strokeWidth={3.5} color={colors.onInk} />
                  </View>
                ) : tile.key === "onPartners" ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Business"
                    onPress={() => void openExternal(BUSINESS_URL)}
                    style={({ pressed }) => [styles.businessButton, pressed && pressedStyle]}
                  >
                    <Text role="caption" tone="muted">Business</Text>
                    <Icon strokeWidth={2.25} name="arrow-up-right" size={14} color={colors.muted} />
                  </Pressable>
                ) : null}
              </Pressable>
            ))}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  content: { padding: space.lg, gap: space.md, paddingBottom: space.xl },
  loading: { height: 120 },
  identity: { alignItems: "center", gap: space.md },
  avatarButton: { width: 72, height: 72 },
  avatar: { width: 72, height: 72, borderRadius: 36, backgroundColor: colors.fill, overflow: "hidden" },
  avatarScrim: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.scrim,
  },
  /** The camera badge says the photo is a button (the web's MESITA-4345). */
  avatarBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.ink,
    borderWidth: 2,
    borderColor: colors.page,
    alignItems: "center",
    justifyContent: "center",
  },
  nameBar: {
    alignSelf: "stretch",
    minHeight: 48,
    borderRadius: radius.lg,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
  },
  instagram: {
    alignSelf: "stretch",
    minHeight: 44,
    borderRadius: radius.lg,
    backgroundColor: colors.paper,
    borderWidth: 1,
    borderColor: colors.border,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
  },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tile: {
    width: "48%",
    flexGrow: 1,
    flexBasis: "46%",
    minHeight: 56,
    backgroundColor: colors.paper,
    borderRadius: radius["2xl"],
    borderWidth: 1,
    borderColor: colors.border,
    boxShadow: shadow.rest,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
  },
  chip: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.fill,
    alignItems: "center",
    justifyContent: "center",
  },
  tileLabel: { flex: 1 },
  /** A row across both columns (Partners, MESITA-5790). */
  row: { width: "100%", flexBasis: "100%" },
  doneBadge: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.ink, alignItems: "center", justifyContent: "center" },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.danger,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  /** Referrals' shortcut to the Business app: a quiet grey outbound button
   *  (the project's own rule for a door out of the app), not a tile badge. */
  businessButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    height: 28,
    borderRadius: radius.lg,
    backgroundColor: colors.fill,
    paddingHorizontal: space.sm,
  },
});
