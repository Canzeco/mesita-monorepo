"use client";

import { useState, useSyncExternalStore } from "react";
import type { AdminPlace } from "../actions";
import { PILL_ROW_CLASS, PillSelect } from "@/components/shell/PerformanceTabs";
import { pillClass } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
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
import { useT } from "@/i18n/useT";

// Profile: the pills and the six boxes. Each box is its own file
// (Profile*Card.tsx); the draft and its save are usePlaceForm.ts, the form's
// model profile-form.ts (MESITA-7019).

/** Profile's boxes, one shown at a time. An address may name one (#reviews). */
const VIEWS = ["basics", "photos", "location", "hours", "links", "reviews", "reservations"] as const;
type View = (typeof VIEWS)[number];

const onHash = (cb: () => void) => {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
};
/** The last box read Settings until MESITA-7538; its old links still open it. */
const readHash = () => window.location.hash.slice(1).replace(/^settings$/, "reservations");

/** `staff`: read by the Google Reviews card (Google's id is staff-only). */
export function PlaceSection({ place, staff = false }: { place: AdminPlace; staff?: boolean }) {
  const t = useT();
  const { savePending } = usePlaceContext();
  const hash = useSyncExternalStore(onHash, readHash, () => "");
  const [picked, setPicked] = useState<View | null>(null);
  const view: View = picked ?? VIEWS.find((k) => k === hash) ?? "basics";
  const { form, limits, set, setChannel, setDay } = usePlaceForm(place);

  const anyPending = savePending;

  return (
    // One box at a time behind a row of pills (MESITA-6781, Pato's canvas; a
    // two-column masonry of every box until then). Every box stays mounted, so
    // a draft survives a pill and the one Save still sends them all.
    // Order: Basics · Photos (with the Profile picture, MESITA-3528) ·
    // Location · Hours · Links · Reviews · Reservations.
    <div className="flex flex-col">
      <div className="mb-4 sm:mb-6">
        <nav aria-label={t("profile.label.profile")} className={cn(PILL_ROW_CLASS, "md:inline-flex")}>
          {VIEWS.map((k) => (
            <button key={k} type="button" aria-pressed={k === view} onClick={() => setPicked(k)} className={pillClass(k === view)}>
              {t(`profile.label.${k}`)}
            </button>
          ))}
        </nav>
        <PillSelect dark label={t("profile.label.profileSection")} className="md:hidden" value={view} options={VIEWS.map((k): [View, string] => [k, t(`profile.label.${k}`)])} onPick={setPicked} />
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

      {/* General's until MESITA-7443. Each row saves on its own tap, apart
          from the form's one Save. */}
      <div hidden={view !== "reservations"} className="flex flex-col gap-4 sm:gap-6">
        <ReservationsPanel />
      </div>
    </div>
  );
}
