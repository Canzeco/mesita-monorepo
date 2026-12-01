"use client";

import { Fragment } from "react";
import { useRouter } from "next/navigation";
import { ScreenHeader } from "@/components/consumer/nav/Screen";
import { RowDivider, SettingsGroup } from "@/components/consumer/me/settings-rows";
import { Skeleton, SkeletonLine } from "@/components/shared/Skeleton";
import { SettingsRowSkeleton } from "@/app/(shell)/me/me-skeletons";
import { goBack } from "@/lib/navigate";

/** Flat settings rows in bones, hairlines between, as the page draws them. */
function Rows({ n }: { n: number }) {
  return (
    <SettingsGroup flat>
      {Array.from({ length: n }, (_, i) => (
        <Fragment key={i}>
          {i > 0 && <RowDivider />}
          <SettingsRowSkeleton />
        </Fragment>
      ))}
    </SettingsGroup>
  );
}

/** The frame a place subpage paints while its place read is out
 *  (MESITA-4111): PlaceSubpage's own (the header, the place's name line),
 *  then each page's body in bones (MESITA-5319; one generic frame of white
 *  boxes before): Contact's rows, Report's question over its reasons,
 *  Upgrade's pane, the Menu's page filling the card. Back works during the wait, and goes where every Back
 *  goes (goBack, MESITA-4601): the screen under this one, or the place. */
export function PlaceSubpageLoading({ title }: { title: "Contact" | "Report" | "Upgrade" | "Menu" }) {
  const router = useRouter();
  return (
    <div className="bg-background flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy>
      <ScreenHeader title={title} onBack={() => goBack(router)} />
      <SkeletonLine className="shrink-0 px-4 pt-2 pb-1 text-xs" bar="inset-x-0 mx-auto w-32" />
      {title === "Contact" ? (
        <div className="flex flex-col gap-3 px-4 py-2">
          <Rows n={3} />
        </div>
      ) : title === "Report" ? (
        <div className="px-5 py-2">
          <p className="text-sm font-semibold">Why are you reporting this place?</p>
          <div className="mt-2">
            <Rows n={5} />
          </div>
        </div>
      ) : title === "Menu" ? (
        <div className="flex min-h-0 flex-1 flex-col px-4 py-2">
          <Skeleton className="min-h-0 w-full flex-1 rounded-xl" />
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-5 py-2">
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-14 w-full rounded-2xl" />
          <Skeleton className="h-14 w-full rounded-2xl" />
        </div>
      )}
    </div>
  );
}
