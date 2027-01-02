import { CodeIcon } from "@phosphor-icons/react/dist/ssr";
import { notFound } from "next/navigation";
import { LeaveRow, PlaceSettings } from "@/components/places/PlaceSettings";
import { ComingSoon } from "@/components/shell/ComingSoon";
import { LoadFailed } from "@/components/shell/Page";
import { TeamCard } from "@/components/team/TeamCard";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { getMyPlaces } from "@/lib/api/my-places";
import { flagOn } from "@/lib/identity";
import { getManagePlace } from "@/lib/place-view";
import type { OnboardingState } from "@/lib/onboarding";
import { SETTINGS_VIEWS, settingsHref } from "@/lib/routes";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("profile.label.settings"); } };

// Settings (MESITA-7660, Pato 2026-12-22): three sub-pages, each its address.
//   team   who runs this place: its owner, editors and viewers, the open
//          invites, and Invite. Everyone on the team sees it; the owner
//          invites, changes roles and removes (MESITA-7554). An editor or
//          a viewer has Leave this place under it (MESITA-7696).
//   place  every life-cycle action of the place, one row each (MESITA-7696):
//          Transfer this place, its Partner account (a link to Payments ›
//          Account), Terminate account (../terminate, MESITA-7751; neither
//          row with no account) and Remove this place. A Closing place whose account is open says
//          where to end it once `commerce_terminate` is on, and support
//          until then (MESITA-7699). Its owner's alone: for anyone else the address
//          is a 404 and the bar leaves it out. The owner is whoever holds the
//          owner seat (`seat`), Mesita staff or not: `role` says `superadmin`
//          for staff who own the place, which hid this page from them. The
//          places you own are business-my-places-get's.
//   developers  Mesita's MCP and API, coming soon at every place, for the
//          whole team (MESITA-8162, MESITA-8255). No key, no button.
// The server enforces every rule (business-team-get and its doors,
// business-place-transfer, business-place-remove); this only draws.
// Notifications and language are the person's: they are on Account.
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  const known = SETTINGS_VIEWS.find((v) => v === view);
  if (!known) notFound();
  if (known === "developers") {
    const t = await getServerT();
    return <ComingSoon icon={CodeIcon} title={t("tabs.soonTitle")} body={t("tabs.developersSoon")} />;
  }
  // The layout's request-cached read: your role here.
  const manage = await getManagePlace(id);
  const owner = manage?.seat === "owner";
  if (known === "place" && !owner) notFound();
  if (known === "team") {
    return (
      <div className="flex flex-col gap-4 sm:gap-6">
        <TeamCard placeId={id} table />
        {manage && (manage.seat === "editor" || manage.seat === "viewer") ? <LeaveRow placeId={id} name={manage.place.name ?? null} /> : null}
      </div>
    );
  }
  const [mine, t, canEnd] = await Promise.all([getMyPlaces(), getServerT(), flagOn("commerce_terminate")]);
  const place = mine.ok ? (mine.data.places.find((p) => p.place_id === id) ?? null) : null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {place ? (
        <PlaceSettings place={place} commerce={commerceState(place, manage?.onboarding ?? null)} canEnd={canEnd} />
      ) : (
        <LoadFailed title={t("owner.loadError")} message={mine.ok ? t("owner.placeNotYours") : mine.error} retryHref={settingsHref(id, "place")} />
      )}
    </div>
  );
}

/** The Partner account's state for its row: null with no account (no row).
 *  A place being removed says its account's own status; else a signed
 *  agreement is an account, selling once every step is done. */
function commerceState(place: { sells?: boolean; closing?: { commerce?: string | null } | null }, onboarding: OnboardingState | null): "selling" | "notSelling" | "ended" | null {
  const status = place.closing?.commerce ?? (onboarding?.credit_account_signed === true ? "open" : null);
  if (!status) return null;
  if (status !== "open") return "ended";
  return place.sells === true ? "selling" : "notSelling";
}
