import { useQuery } from "@tanstack/react-query";
import { Redirect, useRouter, type Href } from "expo-router";
import { RefreshControl, StyleSheet, View } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, space } from "@/theme";

import { SETTINGS_VIEWS, settingsHref, TAB_META, type SettingsView } from "../access/menu";
import { useBusinessIdentity } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { Pill } from "../components/pill";
import { getTeam } from "../general/api";
import { TeamCard } from "../general/team-card";
import { useMyPlaces } from "../places/my-places";
import { PlaceSettings } from "../places/place-settings";

// SETTINGS (web-business places/[id]/settings/[view], MESITA-7660, Pato
// 2026-12-22): one place's settings, two sub-pages as pills.
//   Team   the owner, editors and viewers and the open invites; the owner
//          (and Mesita staff) invite by Google email, set a role, remove and
//          cancel, as on the web (MESITA-7554). Nothing else.
//   Place  Transfer this place and Remove this place, each a row with one
//          line saying what it does. Its owner's alone: anyone else has no
//          pills, and its address opens Team.
// The server enforces every rule. Notifications are the person's, like
// language: they are on Account. Leaving a place that is not yours is on
// Places' rows.

export function SettingsScreen({ placeId, view }: { placeId: string; view: SettingsView }) {
  const { guestId } = useSession();
  const router = useRouter();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  // TeamCard reads the same key: one read, and pull-to-refresh reads it again.
  const team = useQuery({ queryKey: ["business", "team", guestId, placeId], queryFn: ({ signal }) => getTeam(placeId, signal) });
  const mine = useMyPlaces();
  const meta = TAB_META.settings;
  const owner = team.data?.role === "owner";
  // Place is its owner's page: once the role is read, anyone else gets Team.
  if (view === "place" && team.data && !owner) return <Redirect href={settingsHref(placeId, "team") as Href} />;
  const place = mine.data?.places.find((p) => p.place_id === placeId) ?? null;
  const label: Record<SettingsView, string> = { team: t("tabs.label.team"), place: t("common.label.place") };
  const refetch = () => {
    void team.refetch();
    void mine.refetch();
  };
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={team.isRefetching || mine.isRefetching} onRefresh={refetch} />}>
      <PageHead title={meta.label} sub={t(`tabs.${meta.line}`)} />
      {owner ? (
        <View style={styles.pills} accessibilityLabel={meta.label}>
          {SETTINGS_VIEWS.map((k) => (
            <Pill key={k} label={label[k]} primary={k === view} onPress={() => k !== view && router.replace(settingsHref(placeId, k) as Href)} />
          ))}
        </View>
      ) : null}
      {view === "team" ? <TeamCard placeId={placeId} t={t} lng={lng} /> : owner && place ? <PlaceSettings place={place} t={t} /> : null}
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
  pills: { flexDirection: "row", gap: space.sm },
});
