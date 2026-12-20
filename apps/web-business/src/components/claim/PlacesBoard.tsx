"use client";

// Places (MESITA-3152, redesigned MESITA-6642 to the "Mesita Business —
// Places" canvas; Pato 2026-12-10: "make better design"): one ink Working on
// card, the place the side menu works on (its photo, name and role, Edit
// profile), over Your places, the places you run or asked to run as plain
// hairline rows. The old page drew the working place twice (Selected, then
// again in Yours); now the card names it once and its row says Working on it.
// Select on a row makes it the menu's place without opening it; Open goes to
// its profile. The pick lives in lib/shell-place.ts, remembered on this
// browser.
//
// MESITA-5769: every row has a next action. A claim Mesita is checking says
// what Mesita does and when, and View opens it (/claim/<id> shows the
// waiting panel); one that ended or was refused says why, with Claim again.
// The card shows only when there is a place to work on. The search sits
// above the board on the same page, Explore places (MESITA-6720).
// Sentences come from the catalogs (places.*); buttons stay English.

import Link from "next/link";
import { CheckCircle2, Clock, Store } from "lucide-react";
import type { MyOrganization, MyPlace, MyPlaceState } from "@/lib/api/identity";
import { useT } from "@/i18n/useT";
import { selectShellPlace, useTrustedShellPlace } from "@/lib/shell-place";
import { claimHref, placeTabHref } from "@/lib/routes";
import { roleLabel } from "@/lib/roles";

const STATE_KEY: Record<MyPlaceState, string> = {
  owner: "places.stateOwner",
  pending: "places.statePending",
  expired: "places.stateExpired",
  rejected: "places.stateRejected",
};

const PRIMARY =
  "bg-action-business text-action-business-foreground inline-flex h-11 shrink-0 items-center rounded-full px-5 text-sm font-semibold transition-opacity hover:opacity-90";
const SECONDARY =
  "border-border hover:bg-muted/60 inline-flex h-11 shrink-0 items-center rounded-full border-[1.5px] px-5 text-sm font-semibold transition-colors";

function Thumb({ photo, size = "size-14", radius = "rounded-2xl" }: { photo: string | null; size?: string; radius?: string }) {
  return photo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={photo} alt="" className={`${size} ${radius} shrink-0 object-cover`} />
  ) : (
    <span className={`bg-muted text-muted-foreground flex ${size} ${radius} shrink-0 items-center justify-center`}>
      <Store className="size-5" aria-hidden />
    </span>
  );
}

/** The page header's one button: Add a place, in the brand's pink. */
export function PlacesBoard({ places, isSuperAdmin, organizations }: { places: MyPlace[]; isSuperAdmin: boolean; organizations: MyOrganization[] }) {
  const t = useT();
  const run = places.filter((p) => p.state === "owner");
  // The same choice the side menu makes: your pick while you still run it
  // (staff: any place they opened that still opens, MESITA-3590), else the
  // first place you run.
  const picked = useTrustedShellPlace(isSuperAdmin, run.map((p) => p.place_id));
  const mine = run.find((p) => p.place_id === (picked?.id ?? run[0]?.place_id)) ?? null;
  const selected = picked
    ? { id: picked.id, name: mine?.name ?? picked.name, photo: mine?.photo ?? picked.photo, role: mine?.role ?? null }
    : mine
      ? { id: mine.place_id, name: mine.name, photo: mine.photo, role: mine.role }
      : null;
  const roleLine = roleLabel(selected?.role) ?? (isSuperAdmin ? t("claim.label.mesitaStaff") : null);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-10">
      {selected ? (
        <section
          aria-label={t("places.workingOn")}
          className="bg-foreground text-background flex flex-wrap items-center gap-5 rounded-3xl p-5 sm:gap-6 sm:p-6"
        >
          <Thumb photo={selected.photo} size="size-20 sm:size-24" radius="rounded-2xl" />
          <div className="flex min-w-0 flex-[1_1_220px] flex-col gap-1">
            <span className="type-eyebrow text-background/60">{t("places.workingOn")}</span>
            <p className="truncate font-sans text-2xl font-extrabold tracking-tight">{selected.name ?? t("places.unnamed")}</p>
            {roleLine ? <p className="text-background/75 text-sm">{roleLine}</p> : null}
          </div>
          <Link
            href={placeTabHref(selected.id, "profile")}
            className="bg-background text-foreground inline-flex h-12 shrink-0 items-center rounded-full px-6 text-sm font-semibold transition-opacity hover:opacity-90"
          >
            {t("claim.label.editProfile")}
          </Link>
        </section>
      ) : null}

      <section aria-label={t("claim.label.yourPlaces")} className="flex flex-col">
        <div className="border-border flex items-baseline justify-between border-b pb-3">
          <h2 className="font-sans text-sm font-bold tracking-normal">{t("claim.label.yourPlaces")}</h2>
          {places.length > 0 ? <span className="text-muted-foreground text-sm tabular-nums">{places.length}</span> : null}
        </div>

        {places.length > 0 ? (
          <ul className="divide-border divide-y">
            {places.map((p) => {
              const isSelected = selected?.id === p.place_id;
              return (
                <li key={p.place_id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                  <Thumb photo={p.photo} />
                  <div className="min-w-0 flex-[1_1_200px]">
                    <p className="truncate text-base font-semibold">{p.name ?? t("places.unnamed")}</p>
                    <p className="text-muted-foreground text-sm">
                      {p.state === "pending" ? <Clock className="mr-1 inline size-3.5 align-[-2px]" aria-hidden /> : null}
                      {/* Which business it is in, once there are two (MESITA-7443). */}
                      {(organizations.length > 1 && p.state === "owner" && organizations.find((o) => o.id === p.organization_id)?.name) || (p.join ? t(`places.join_${p.join.status}`, { name: p.join.organization ?? t("places.joinOwner") }) : t(STATE_KEY[p.state]))}
                    </p>
                    {p.state === "rejected" && p.decision_note ? (
                      <p className="text-muted-foreground mt-1 text-sm">{t("places.rejectedNote", { note: p.decision_note })}</p>
                    ) : null}
                  </div>
                  {p.state === "owner" ? (
                    <div className="flex shrink-0 items-center gap-2">
                      {isSelected ? (
                        <span className="inline-flex h-9 items-center gap-1.5 rounded-full bg-status-green text-status-green-foreground px-3 text-sm font-semibold">
                          <CheckCircle2 className="size-4" aria-hidden /> {t("places.current")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => selectShellPlace({ id: p.place_id, name: p.name, photo: p.photo })}
                          className={SECONDARY}
                        >
                          {t("claim.label.select")}
                        </button>
                      )}
                      <Link href={placeTabHref(p.place_id, "profile")} className={PRIMARY}>
                        {t("common.label.open")}
                      </Link>
                    </div>
                  ) : p.state === "pending" || p.join?.status === "declined" ? (
                    <Link href={claimHref(p.place_id)} className={SECONDARY}>
                      {t("claim.label.view")}
                    </Link>
                  ) : (
                    <Link href={claimHref(p.place_id)} className={SECONDARY}>
                      {t("claim.label.claimAgain")}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          // Staff with no place of their own (owners with none go to Add a
          // place): the board still says where a place shows up.
          <div className="flex flex-col items-start gap-3 py-8">
            <p className="text-muted-foreground max-w-md text-sm">{t("places.subNew")}</p>
            <a href="#find" className={PRIMARY}>
              {t("claim.label.findYourPlace")}
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
