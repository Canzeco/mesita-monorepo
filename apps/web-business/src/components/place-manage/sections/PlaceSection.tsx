"use client";

import type { AdminPlace } from "../actions";
import { useProfileView } from "@/lib/profile-view";
import { useCapabilities } from "@/lib/place-tab";
import { usePlaceContext } from "../PlaceContext";
import { ReservationsPanel } from "@/components/place-manage/sections/ReservationsPanel";
import { ReviewsSummary } from "./ReviewsSummary";
import { PhotosCard } from "./PhotosCard";
import { ProfilePictureCard } from "./ProfilePictureCard";
import { ProfileBasicsCard } from "./ProfileBasicsCard";
import { ProfileLocationCard } from "./ProfileLocationCard";
import { ProfileHoursCard } from "./ProfileHoursCard";
import { ProfileLinksCard } from "./ProfileLinksCard";
import { usePlaceForm } from "./usePlaceForm";

// Profile's boxes, one shown at a time: the one the address names
// (`#reviews`), picked on the header's sub-page bar (MESITA-7676; a row of
// pills here before). Each box is its own file (Profile*Card.tsx); the draft
// and its save are usePlaceForm.ts, the form's model profile-form.ts
// (MESITA-7019).

/** `staff`: read by the Google Reviews card (Google's id is staff-only). */
export function PlaceSection({ place, staff = false }: { place: AdminPlace; staff?: boolean }) {
  const { savePending } = usePlaceContext();
  const view = useProfileView();
  const capabilities = useCapabilities();
  const { form, limits, set, setChannel, setDay } = usePlaceForm(place);

  const anyPending = savePending;

  return (
    // One box at a time (MESITA-6781, Pato's canvas; a two-column masonry of
    // every box until then). Every box stays mounted, so
    // a draft survives a pick and the one Save still sends them all.
    // Order: Basics · Photos (with the Profile picture, MESITA-3528) ·
    // Location · Hours · Links · Reviews · Reservations.
    <div className="flex flex-col">
      <div hidden={view !== "basics"}>
        <ProfileBasicsCard place={place} form={form} set={set} limits={limits} anyPending={anyPending} />
      </div>

      <div hidden={view !== "photos"} className="flex flex-col gap-4 sm:gap-6">
        <PhotosCard place={place} staff={staff} />
        <ProfilePictureCard place={place} />
      </div>

      <div hidden={view !== "location"}>
        <ProfileLocationCard place={place} />
      </div>

      <div hidden={view !== "hours"}>
        <ProfileHoursCard timezone={place.timezone} form={form} setDay={setDay} anyPending={anyPending} />
      </div>

      <div hidden={view !== "links"}>
        <ProfileLinksCard place={place} form={form} set={set} setChannel={setChannel} anyPending={anyPending} />
      </div>

      <div hidden={view !== "reviews"}>
        <ReviewsSummary staff={staff} />
      </div>

      {/* General's until MESITA-7443. Each row saves on its own tap, apart
          from the form's one Save. */}
      {/* MESITA-7700: not there at all while Reservations is off. */}
      {capabilities.reservations ? (
        <div hidden={view !== "reservations"} className="flex flex-col gap-4 sm:gap-6">
          <ReservationsPanel />
        </div>
      ) : null}
    </div>
  );
}
