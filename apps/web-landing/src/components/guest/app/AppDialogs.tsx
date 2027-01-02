"use client";

import { useEffect, useState } from "react";
import {
  CalendarCheck,
  Compass,
  Heart,
  type LucideIcon,
} from "lucide-react";
import { useLocale, useT } from "@/i18n/useT";
import { goReserveHref } from "@/lib/app-site";
import { LocalDialog } from "../home/LocalDialog";
import { CloseButton, QrRow, StorePills } from "../modal/parts";
import {
  APP_DIALOG_EVENT,
  type AppDialogDetail,
  type AppDialogKind,
} from "./open-app-dialogs";

// THE APP MODALS (MESITA-6664; the Design canvas's Modals row, MESITA-6946).
// One white sheet each, the close top right:
// - Reserve and Like (MESITA-6690) ask the guest to use the app
//   for that place: a wine top with the place's name and an icon, the title,
//   the line, the app's feature that does it (its listing words), the store
//   pills, the QR row.
// Reserve opens Mesita Go instead, with the place chosen, while its door is
// open (MESITA-8275): a new tab, or this one where a browser opens none.
// Getting the app itself is the /consumer-app page, never a modal (Pato:
// "modals are redundant", MESITA-7300).

const ASK: Record<
  AppDialogKind,
  {
    Icon: LucideIcon;
    feature: "book" | "find";
    FeatureIcon: LucideIcon;
  }
> = {
  reserve: { Icon: CalendarCheck, feature: "book", FeatureIcon: CalendarCheck },
  like: { Icon: Heart, feature: "find", FeatureIcon: Compass },
};

export function AppDialogs({ goReserve }: { goReserve: boolean }) {
  const t = useT();
  const language = useLocale();
  const [open, setOpen] = useState<AppDialogDetail | null>(null);
  const kind = open?.kind ?? null;
  const place = open?.place ?? "";
  useEffect(() => {
    const on = (e: Event) => {
      const { detail } = e as CustomEvent<AppDialogDetail>;
      if (goReserve && detail.kind === "reserve" && detail.placeId) openGo(goReserveHref(detail.placeId, language));
      else setOpen(detail);
    };
    window.addEventListener(APP_DIALOG_EVENT, on);
    return () => window.removeEventListener(APP_DIALOG_EVENT, on);
  }, [goReserve, language]);
  const close = () => setOpen(null);
  const title = kind ? t(`guest.appAsk.${kind}Title`, { place }) : "";
  return (
    <LocalDialog open={kind !== null} onClose={close} ariaLabel={title} fit>
      <div
        className="relative flex min-h-0 flex-col overflow-y-auto"
        data-app-dialog={kind ?? undefined}
      >
        {kind ? (
          <AskInApp kind={kind} place={place} title={title} onClose={close} />
        ) : null}
      </div>
    </LocalDialog>
  );
}

function openGo(href: string) {
  const tab = window.open(href, "_blank");
  if (tab) tab.opener = null;
  else window.location.assign(href);
}

function AskInApp({
  kind,
  place,
  title,
  onClose,
}: {
  kind: AppDialogKind;
  place: string;
  title: string;
  onClose: () => void;
}) {
  const t = useT();
  const { Icon, feature, FeatureIcon } = ASK[kind];
  return (
    <>
      <CloseButton onClick={onClose} dark />
      <div className="bg-ds-ink relative h-[104px] shrink-0">
        {place ? (
          <span className="bg-ds-paper/10 text-ds-on-dark absolute top-[18px] left-6 max-w-[calc(100%-96px)] truncate rounded-full px-3 py-2 text-ds-footnote font-bold">
            {place}
          </span>
        ) : null}
        <span className="rounded-ds-lg border-ds-paper bg-ds-tint text-ds-ink absolute -bottom-6 left-6 flex size-[52px] items-center justify-center border-[3px]">
          <Icon aria-hidden className="size-6" strokeWidth={2} />
        </span>
      </div>
      <div className="flex flex-col gap-4 px-6 pt-10 pb-6">
        <div className="flex flex-col gap-2">
          <h2 className="text-ds-ink text-ds-title-2 leading-7 font-bold">
            {title}
          </h2>
          <p className="text-ds-muted text-ds-subhead">
            {t(`guest.appAsk.${kind}Line`, { place })}
          </p>
        </div>
        <div className="rounded-ds-lg bg-ds-fill flex items-start gap-3 p-4">
          <span className="rounded-ds-sm bg-ds-paper text-ds-ink flex size-9 shrink-0 items-center justify-center">
            <FeatureIcon aria-hidden className="size-[19px]" strokeWidth={2} />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-ds-ink text-ds-subhead font-bold">
              {t(`guest.apps.listing.${feature}.title`)}
            </span>
            <span className="text-ds-muted text-ds-subhead">
              {t(`guest.apps.listing.${feature}.line`)}
            </span>
          </span>
        </div>
        <StorePills />
        <QrRow />
      </div>
    </>
  );
}
