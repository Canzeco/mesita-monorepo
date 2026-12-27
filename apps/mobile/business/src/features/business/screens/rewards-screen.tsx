import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, type Href } from "expo-router";
import { RefreshControl, StyleSheet, View } from "react-native";

import { ErrorState } from "@/components/error-state";
import { FormScroll } from "@/components/form-scroll";
import { SaveBar } from "@/components/save-bar";
import { Skeleton } from "@/components/skeleton";
import { useSession } from "@/features/auth";
import { businessColors as colors, radius, space } from "@/theme";

import { useLoyaltyBar } from "../access/business-bar";
import { rewardsHref, TAB_META, type RewardsView } from "../access/menu";
import { useBusinessIdentity, useFramePlace } from "../access/queries";
import { useBusinessLng, useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { getRewards, rewardsError } from "../rewards/api";
import { CardPreview, CardView, useRewardsForm } from "../rewards/card-view";
import { membersKey } from "../rewards/members-card";
import { noticesKey, NoticesView } from "../rewards/notices-view";
import { QrView } from "../rewards/qr-view";

// REWARDS (web-business places/[id]/rewards/[view], MESITA-7708): the guests'
// visits card, two sub-pages.
//   Card   the switch, the numbers, the settings and the members; before the
//          first save, one panel that turns it on.
//   Notifications  one line to the card's holders and what was sent
//          (MESITA-8067), behind the flag `place_notices`.
//   QR     the sheet the place prints, shared as a PDF.
// There while Mesita's Rewards switch is on, or at a test place; the frame
// sends its address to Customers anywhere else. Everyone on the team sees it;
// a viewer changes nothing, and the server refuses them too.

export function RewardsScreen({ placeId, view }: { placeId: string; view: RewardsView }) {
  const { guestId } = useSession();
  const router = useRouter();
  const client = useQueryClient();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const lng = useBusinessLng(languageOn);
  const queryKey = ["business", "rewards", guestId, placeId];
  const read = useQuery({ queryKey, queryFn: ({ signal }) => getRewards(placeId, signal) });
  const frame = useFramePlace(placeId);
  const canEdit = frame.data?.role !== "viewer";
  const form = useRewardsForm(placeId, read.data, queryKey, canEdit, t);
  const meta = TAB_META.rewards;
  const go = (to: RewardsView) => router.replace(rewardsHref(placeId, to) as Href);
  const refetch = () => {
    void read.refetch();
    void client.invalidateQueries({ queryKey: membersKey(guestId, placeId) });
    void client.invalidateQueries({ queryKey: noticesKey(guestId, placeId) });
  };
  const bar2 = useLoyaltyBar(placeId, view, t);
  const bar = view === "card" && form.saved?.saved && (form.changed.length > 0 || form.busy === "draft" || form.savedNow || form.error?.on === "draft");
  return (
    <View style={styles.page}>
      <FormScroll style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={read.isRefetching} onRefresh={refetch} />}>
        <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} subPages={bar2} />
        {read.data ? (
          view === "preview" ? (
            <CardPreview rewards={read.data} t={t} onStamps={() => go("card")} />
          ) : view === "card" ? (
            <CardView placeId={placeId} rewards={read.data} form={form} canEdit={canEdit} t={t} lng={lng} onQr={() => go("qr")} />
          ) : view === "notifications" ? (
            <NoticesView placeId={placeId} holders={read.data.stats.members} canEdit={canEdit} t={t} lng={lng} />
          ) : (
            <QrView placeId={placeId} rewards={read.data} language={lng.startsWith("es") ? "es" : "en"} t={t} onCard={() => go("card")} />
          )
        ) : read.isError ? (
          <ErrorState title={t(view === "card" ? "rewards.loadError" : "rewards.sheetError")} message={rewardsError(t, read.error)} onRetry={refetch} />
        ) : (
          <Skeleton style={styles.bone} />
        )}
      </FormScroll>
      {bar ? (
        <View style={styles.bar}>
          <SaveBar
            dirty={form.changed.length}
            names={form.changed}
            saving={form.busy === "draft"}
            saved={form.savedNow}
            error={form.error?.on === "draft" ? form.error.text : null}
            onDiscard={form.discard}
            onSave={() => void form.save()}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  bone: { height: 420, borderRadius: radius["2xl"] },
  bar: { paddingHorizontal: space.md, paddingBottom: space.md, backgroundColor: colors.page },
});
