import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Alert, Pressable, RefreshControl, StyleSheet } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { Text } from "@/components/text";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, pressedStyle, radius, space } from "@/theme";

import { PLACES, TAB_META } from "../access/menu";
import { businessKeys, useBusinessIdentity } from "../access/queries";
import { forgetPlace } from "../access/side";
import { useBusinessT, type BusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { ErrorLine, FreeRow, PlainCard } from "../components/settings-card";
import { getTeam, leavePlace } from "../general/api";
import { NotificationsCard } from "../general/notifications-card";
import { TeamCard } from "../general/team-card";
import { attempt } from "../payments/rules";

// TEAM (web-business places/[id]/team, MESITA-7554, MESITA-7589): one
// place's team, its own page. The owner, editors and viewers and the open
// invites; the owner (and Mesita staff) invite by Google email, set a role,
// remove and cancel, as on the web. The server enforces every rule.
// General is gone (MESITA-7589): Reservations and the booking phone live in
// Profile's Reservations pill (MESITA-7585), Visibility is staff's on Admin,
// and Notifications, your own push switches on this team's seat, sit under
// the team (the web has none, MESITA-7231: only this app gets the pushes;
// bid pushes read them). Leave place stays under the team for an editor or a viewer:
// the web puts it on Places' rows, which the phone's Places does not have yet.

export function TeamScreen({ placeId }: { placeId: string }) {
  const { guestId } = useSession();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  // TeamCard reads the same key: one read, and pull-to-refresh reads it again.
  const team = useQuery({ queryKey: ["business", "team", guestId, placeId], queryFn: ({ signal }) => getTeam(placeId, signal) });
  const meta = TAB_META.team;
  // An owner never leaves (the server answers take_out, MESITA-7469); staff hold no seat.
  const leaves = team.data?.role === "editor" || team.data?.role === "viewer";
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={team.isRefetching} onRefresh={() => void team.refetch()} />}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} />
      <TeamCard placeId={placeId} t={t} lng={lng} />
      <NotificationsCard placeId={placeId} t={t} />
      {leaves ? <LeaveCard placeId={placeId} t={t} /> : null}
    </FormScroll>
  );
}

function LeaveCard({ placeId, t }: { placeId: string; t: BusinessT }) {
  const router = useRouter();
  const client = useQueryClient();
  const { guestId } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function ask() {
    setError(null);
    Alert.alert(t("general.leaveTitle"), t("general.leaveConfirm"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Leave place",
        style: "destructive",
        onPress: () => {
          setBusy(true);
          void attempt(leavePlace(placeId)).then((r) => {
            if (!r.ok) {
              setBusy(false);
              return setError(r.code === "transfer_first" ? t("general.leaveTransferFirst") : r.error);
            }
            // The side menu stops naming the place you just left.
            forgetPlace(placeId);
            void client.invalidateQueries({ queryKey: businessKeys.identity(guestId) });
            router.replace(PLACES as Href);
          });
        },
      },
    ]);
  }

  return (
    <>
      <PlainCard title="Leave place">
        <FreeRow style={styles.leave}>
          <Text role="small">{t("general.leaveAbout")}</Text>
          <Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={ask} style={({ pressed }) => [styles.leaveButton, (pressed || busy) && pressedStyle]}>
            <Text role="label" tone="danger">
              Leave place
            </Text>
          </Pressable>
        </FreeRow>
      </PlainCard>
      <ErrorLine text={error} />
    </>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  leave: { gap: space.md },
  leaveButton: { height: 40, alignItems: "center", justifyContent: "center", alignSelf: "flex-start", paddingHorizontal: 16, borderRadius: radius.full, borderWidth: 1, borderColor: colors.danger },
});
