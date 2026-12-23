import { useQuery } from "@tanstack/react-query";
import { Redirect, useRouter, type Href } from "expo-router";
import { RefreshControl, StyleSheet } from "react-native";

import { FormScroll } from "@/components/form-scroll";
import { useSession } from "@/features/auth";
import { useLocale } from "@/lib/i18n/useT";
import { businessColors as colors, space } from "@/theme";

import { SETTINGS_VIEWS, settingsHref, TAB_META, type SettingsView } from "../access/menu";
import { useBusinessIdentity, useCapabilities, useFramePlace } from "../access/queries";
import { useBusinessT } from "../access/words";
import { PageHead } from "../components/page-head";
import { getTeam } from "../general/api";
import { TeamCard } from "../general/team-card";
import { useMyPlaces } from "../places/my-places";
import { commerceState, LeaveRow, PlaceSettings } from "../places/place-settings";

// SETTINGS (web-business places/[id]/settings/[view], MESITA-7660, Pato
// 2026-12-22): one place's settings, two sub-pages as pills.
//   Team   the owner, editors and viewers and the open invites; the owner
//          (and Mesita staff) invite by Google email, set a role, remove and
//          cancel, as on the web (MESITA-7554). An editor or a viewer has
//          Leave this place under it (MESITA-7696; also on Places' rows).
//   Place  every life-cycle action of the place, one row each with one line
//          saying what it does (MESITA-7696): Transfer this place, its
//          Commerce account (opens Payments › Account), Terminate
//          account (MESITA-7751; neither row with no account) and
//          Remove this place. Its owner's
//          alone: anyone else has no bar, and its address opens Team. The
//          owner is whoever holds the owner seat (`seat`), Mesita staff or
//          not: `role` says `superadmin` for staff who own the place, which
//          hid this page from them.
// The server enforces every rule. Notifications are the person's, like
// language: they are on Account.

export function SettingsScreen({ placeId, view }: { placeId: string; view: SettingsView }) {
  const { guestId } = useSession();
  const router = useRouter();
  const languageOn = useBusinessIdentity().data?.flags.business_language === true;
  const t = useBusinessT(languageOn);
  // MESITA-7700: with Payments off the Commerce row is not there.
  const paymentsOn = useCapabilities().payments;
  const locale = useLocale();
  const lng = languageOn ? locale : "en";
  // TeamCard reads the same key: one read, and pull-to-refresh reads it again.
  const team = useQuery({ queryKey: ["business", "team", guestId, placeId], queryFn: ({ signal }) => getTeam(placeId, signal) });
  const mine = useMyPlaces();
  const meta = TAB_META.settings;
  const frame = useFramePlace(placeId);
  const seat = frame.data?.seat ?? null;
  const owner = seat === "owner";
  // Place is its owner's page: once the seat is read, anyone else gets Team.
  if (view === "place" && frame.data && !owner) return <Redirect href={settingsHref(placeId, "team") as Href} />;
  const place = mine.data?.places.find((p) => p.place_id === placeId) ?? null;
  const label: Record<SettingsView, string> = { team: t("tabs.label.team"), place: t("common.label.place") };
  const refetch = () => {
    void team.refetch();
    void mine.refetch();
    void frame.refetch();
  };
  return (
    <FormScroll style={styles.page} contentContainerStyle={styles.body} refreshControl={<RefreshControl refreshing={team.isRefetching || mine.isRefetching} onRefresh={refetch} />}>
      <PageHead
        title={meta.label}
        sub={t(seat === "editor" || seat === "viewer" ? "tabs.settingsTeam" : `tabs.${meta.line}`)}
        subPages={owner ? { label: meta.label, value: view, items: SETTINGS_VIEWS.map((k) => ({ key: k, label: label[k], line: t(`tabs.line.${k}`) })), onPick: (k) => router.replace(settingsHref(placeId, k) as Href) } : null}
      />
      {view === "team" ? (
        <>
          <TeamCard placeId={placeId} t={t} lng={lng} />
          {seat === "editor" || seat === "viewer" ? <LeaveRow placeId={placeId} name={frame.data?.name ?? null} t={t} /> : null}
        </>
      ) : owner && place ? (
        <PlaceSettings place={place} commerce={paymentsOn ? commerceState(place, frame.data?.onboarding.credit_account_signed ?? null) : null} t={t} />
      ) : null}
    </FormScroll>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.page },
  body: { padding: space.lg, paddingTop: space.xl, paddingBottom: space.xxl, gap: space.lg },
});
