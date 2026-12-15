"use client";

import { useState, useSyncExternalStore } from "react";
import type { AdminPlace } from "../actions";
import { PILL_ROW_CLASS, PillSelect, pillClass } from "@/components/shell/PerformanceTabs";
import { cn } from "@/lib/utils";
import { usePlaceContext } from "../PlaceContext";
import { ReviewsSummary } from "./ReviewsSummary";
import { PhotosCard } from "./PhotosCard";
import { ProfilePictureCard } from "./ProfilePictureCard";
import { ProfileBasicsCard } from "./ProfileBasicsCard";
import { ProfileLocationCard } from "./ProfileLocationCard";
import { ProfileHoursCard } from "./ProfileHoursCard";
import { ProfileLinksCard } from "./ProfileLinksCard";
import { usePlaceForm } from "./usePlaceForm";

// Profile: the pills and the six boxes. Each box is its own file
// (Profile*Card.tsx); the draft and its save are usePlaceForm.ts, the form's
// model profile-form.ts (MESITA-7019).

/** Profile's boxes, one shown at a time. An address may name one (#reviews). */
const VIEWS = [
  ["basics", "Basics"],
  ["photos", "Photos"],
  ["location", "Location"],
  ["hours", "Hours"],
  ["links", "Links"],
  ["reviews", "Reviews"],
] as const satisfies readonly (readonly [string, string])[];
type View = (typeof VIEWS)[number][0];
const VIEW_OPTIONS = VIEWS.map(([k, l]): [View, string] => [k, l]);

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
const readHash = () => window.location.hash.slice(1);

/** `staff`: read by the Google Reviews card (Google's id is staff-only). */
export function PlaceSection({ place, staff = false }: { place: AdminPlace; staff?: boolean }) {
  const { savePending } = usePlaceContext();
  const hash = useSyncExternalStore(onHash, readHash, () => "");
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked ?? VIEWS.find(([k]) => k === hash)?.[0] ?? "basics";
  const { form, limits, set, setChannel, setDay } = usePlaceForm(place);

  const anyPending = savePending;

  return (
    // One box at a time behind a row of pills (MESITA-6781, Pato's canvas; a
    // two-column masonry of every box until then). Every box stays mounted, so
    // a draft survives a pill and the one Save still sends them all.
    // Order: Basics · Photos (with the Profile picture, MESITA-3528) ·
    // Location · Hours · Links · Reviews.
    <div className="flex flex-col">
      <div className="mb-4 sm:mb-6">
        <nav aria-label="Profile" className={cn(PILL_ROW_CLASS, "md:inline-flex")}>
          {VIEWS.map(([k, label]) => (
            <button key={k} type="button" aria-pressed={k === view} onClick={() => setPicked(k)} className={pillClass(k === view)}>
              {label}
            </button>
          ))}
        </nav>
        <PillSelect dark label="Profile section" className="md:hidden" value={view} options={VIEW_OPTIONS} onPick={setPicked} />
      </div>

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
    </div>
  );
}
