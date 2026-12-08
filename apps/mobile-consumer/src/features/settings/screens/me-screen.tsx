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

/** Where the Business app lives (the web's lib/business-url.ts, MESITA-3103):
 *  the Businesses cell opens it. */
const BUSINESS_URL = "https://business.mesita.ai";

export type MeState =
  | { kind: "anonymous" }
  | { kind: "loading" }
  | { kind: "error"; message: string; offline: boolean; requestId: string | null }
  | { kind: "profile"; profile: Profile; lastUpdated: number | null };

export type MeNav = {
  onProfile: () => void;
  onPlan: () => void;
  onInstagram: () => void;
  onPhone: () => void;
  onNotifications: () => void;
  onTickets: () => void;
  onSaved: () => void;
  onSettings: () => void;
  onPartners: () => void;
};

/** A cell opens a page (`key`) or, leaving the app, an address (`out`).
 *  Labels stay English in every language (glossary). */
type Tile = { label: string; icon: IconName } & ({ key: keyof MeNav; out?: never } | { key?: never; out: string });

/** THE GRID IS TEN CELLS IN FIVE PAIRS (Pato 2026-12-07, MESITA-6331), in
 *  his order. Welcome is gone (MESITA-6212), so its cell and list are too;
 *  Method left Me (Pay, and Buy when a card is saved, still open it);
 *  Referrals is the referral program; Businesses opens the Business app. */
export const ME_TILES: readonly Tile[] = [
  { key: "onProfile", label: "Profile", icon: "user" },
  { key: "onPlan", label: "Plan", icon: "gem" },
  { key: "onInstagram", label: "Instagram", icon: "instagram" },
  { key: "onPhone", label: "Phone", icon: "phone" },
  { key: "onNotifications", label: "Notifications", icon: "bell" },
  { key: "onTickets", label: "Tickets", icon: "ticket" },
  { key: "onSaved", label: "Liked", icon: "heart" },
  { key: "onSettings", label: "Settings", icon: "settings" },
  { key: "onPartners", label: "Referrals", icon: "hand-coins" },
  { out: BUSINESS_URL, label: "Businesses", icon: "store" },
];

/** What the screen reader says for a cell: its name, then what its badge
 *  shows ("Notifications, 3 unseen"; "Tickets, 2 open"), or that it opens
 *  the Business app. The drawn badge and arrow are not read. */
function spokenTile(tile: Tile, count: number, t: ReturnType<typeof useT>): string {
  if (tile.out) return `${tile.label}, ${t("me.spoken.opensBusiness")}`;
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

/** Me: the name and Class, then the web's ten cells. Signed out, the tab is Sign. */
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
            {ME_TILES.map((tile) => {
              const out = tile.out;
              const count = tile.key ? badges[tile.key] ?? 0 : 0;
              return (
                <Pressable
                  key={tile.label}
                  testID={`me-tile-${tile.label}`}
                  accessibilityRole={out ? "link" : "button"}
                  accessibilityLabel={spokenTile(tile, count, t)}
                  onPress={out ? () => void openExternal(out) : tile.key ? nav?.[tile.key] : undefined}
                  style={({ pressed }) => [styles.tile, pressed && pressedStyle]}
                >
                  <View style={styles.chip}>
                    <Icon strokeWidth={2.25} name={tile.icon} size={18} />
                  </View>
                  <Text role="label" numberOfLines={1} style={styles.tileLabel}>{tile.label}</Text>
                  {count > 0 ? (
                    <View style={styles.badge}>
                      <Text role="caption" tone="onInk">{count}</Text>
                    </View>
                  ) : out ? (
                    // A door out of the app wears a quiet grey arrow (the project's rule).
                    <Icon strokeWidth={2.25} name="arrow-up-right" size={16} color={colors.muted} />
                  ) : null}
                </Pressable>
              );
            })}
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
