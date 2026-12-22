import { notFound } from "next/navigation";
import { PlaceSettings } from "@/components/places/PlaceSettings";
import { LoadFailed } from "@/components/shell/Page";
import { SettingsTabs } from "@/components/shell/SettingsTabs";
import { TeamCard } from "@/components/team/TeamCard";
import { getServerT } from "@/i18n/server";
import { word } from "@/i18n/word";
import { getMyPlaces } from "@/lib/api/my-places";
import { getManagePlace } from "@/lib/place-view";
import { SETTINGS_VIEWS, settingsHref } from "@/lib/routes";

export const dynamic = "force-dynamic";
export const metadata = { get title() { return word("profile.label.settings"); } };

// Settings (MESITA-7660, Pato 2026-12-22): two sub-pages, each its address.
//   team   who runs this place: its owner, editors and viewers, the open
//          invites, and Invite. Everyone on the team sees it; the owner
//          invites, changes roles and removes (MESITA-7554).
//   place  Transfer this place and Remove this place. Its owner's alone: for
//          anyone else, Mesita staff too, the address is a 404 and Settings
//          has no pills. The places you own are business-my-places-get's.
// The server enforces every rule (business-team-get and its doors,
// business-place-transfer, business-place-remove); this only draws.
// Notifications and language are the person's: they are on Account.
export default async function Page({ params }: { params: Promise<{ id: string; view: string }> }) {
  const { id, view } = await params;
  const known = SETTINGS_VIEWS.find((v) => v === view);
  if (!known) notFound();
  // The layout's request-cached read: your role here.
  const manage = await getManagePlace(id);
  const owner = manage?.role === "owner";
  if (known === "place" && !owner) notFound();
  if (known === "team") {
    return (
      <div className="flex flex-col gap-4 sm:gap-6">
        {owner ? <SettingsTabs placeId={id} view="team" /> : null}
        <TeamCard placeId={id} table />
      </div>
    );
  }
  const [mine, t] = await Promise.all([getMyPlaces(), getServerT()]);
  const place = mine.ok ? (mine.data.places.find((p) => p.place_id === id) ?? null) : null;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      <SettingsTabs placeId={id} view="place" />
      {place ? (
        <PlaceSettings place={place} />
      ) : (
        <LoadFailed title={t("owner.loadError")} message={mine.ok ? t("owner.placeNotYours") : mine.error} retryHref={settingsHref(id, "place")} />
      )}
    </div>
  );
}
