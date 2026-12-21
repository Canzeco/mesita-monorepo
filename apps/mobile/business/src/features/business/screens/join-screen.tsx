import { useQuery } from "@tanstack/react-query";
import { Redirect, useRouter, type Href } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { Skeleton } from "@/components/skeleton";
import { Text } from "@/components/text";
import { signOut, useSession } from "@/features/auth";
import { businessColors as colors, radius, space } from "@/theme";

import { PLACES, ROLE_LABEL, homeTab, placeHref } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { FreeRow, PlainCard } from "../components/settings-card";
import { getJoinInvite } from "../places/api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** JOIN (web-business join/[id]/page.tsx, MESITA-6944; phone MESITA-7584):
 *  a team invite's link. The identity read takes this person's open invites
 *  first (place_invite_accept), then business-invite-get says where it
 *  stands: joined opens the place; for another account says which email it
 *  was for, with Sign out; ended says it was cancelled, used or is past 14
 *  days, with Places. */
export function JoinScreen({ inviteId }: { inviteId: string }) {
  const router = useRouter();
  const { guestId } = useSession();
  const identity = useBusinessIdentity();
  const t = useBusinessT(identity.data?.flags.business_language === true);
  const valid = UUID.test(inviteId ?? "");
  // Asked only after the identity read, which takes the invite.
  const invite = useQuery({
    queryKey: ["business", "invite", guestId, inviteId],
    queryFn: ({ signal }) => getJoinInvite(inviteId, signal),
    enabled: valid && guestId !== null && identity.isSuccess,
    retry: false,
  });

  if (identity.isPending || (valid && invite.isPending && identity.isSuccess)) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.body}>
        <PageHead title={t("claim.label.joinATeam")} />
        <Skeleton style={styles.bone} />
      </ScrollView>
    );
  }
  if (identity.isError) {
    return (
      <ScrollView style={styles.page} contentContainerStyle={styles.body}>
        <PageHead title={t("claim.label.joinATeam")} />
        <ErrorState title={t("places.loadError")} message={identity.error.message} onRetry={() => void identity.refetch()} />
      </ScrollView>
    );
  }

  const data = invite.data ?? null;
  if (data?.state === "joined") return <Redirect href={placeHref(data.place_id, homeTab(identity.data.flags.bids === true)) as Href} />;

  const place = data ? (data.place_name ?? t("places.unnamed")) : null;
  const other = data?.state === "other_account";
  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.body}>
      <PageHead title={place ? t("account.joinTitle", { place }) : t("account.joinEndedTitle")} />
      <PlainCard title={other ? t("account.joinOtherTitle") : t("account.joinEndedTitle")}>
        <FreeRow style={styles.row}>
          {other && data ? (
            <>
              <Text role="small">{t("account.joinOtherBody", { email: data.email ?? "", role: ROLE_LABEL[data.role] })}</Text>
              <View style={styles.actions}>
                <Pill label={t("account.joinSwitch")} onPress={() => void signOut().finally(() => router.replace("/"))} />
              </View>
            </>
          ) : (
            <>
              <Text role="small">{t("account.joinEndedBody")}</Text>
              <View style={styles.actions}>
                <Pill label={t("account.joinPlaces")} onPress={() => router.replace(PLACES as Href)} />
              </View>
            </>
          )}
        </FreeRow>
      </PlainCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  bone: { height: 160, borderRadius: radius["2xl"] },
  row: { gap: space.md },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
});
