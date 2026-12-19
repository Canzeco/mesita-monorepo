"use client";

import { useEffect, useState } from "react";
import {
  BadgePercent,
  CalendarCheck,
  Compass,
  Heart,
  type LucideIcon,
} from "lucide-react";
import { useT } from "@/i18n/useT";
import { LocalDialog } from "../home/LocalDialog";
import { CloseButton, QrRow, StorePills } from "../modal/parts";
import { APP_DIALOG_EVENT, type AppDialogDetail, type AppDialogKind } from "./open-app-dialogs";

// THE APP MODALS (MESITA-6664; the Design canvas's Modals row, MESITA-6946).
// One white sheet each, the close top right:
// - Reserve, Discounts and Like (MESITA-6690) ask the guest to use the app
//   for that place: a wine top with the place's name and an icon, the title,
//   the line, the app's feature that does it (its listing words), the store
//   pills, the QR row.
// Getting the app itself is the /consumer-app page, never a modal (Pato:
// "modals are redundant", MESITA-7300).

const ASK: Record<
  AppDialogKind,
  { Icon: LucideIcon; feature: "book" | "save" | "find"; FeatureIcon: LucideIcon }
> = {
  reserve: { Icon: CalendarCheck, feature: "book", FeatureIcon: CalendarCheck },
  discounts: { Icon: BadgePercent, feature: "save", FeatureIcon: BadgePercent },
  like: { Icon: Heart, feature: "find", FeatureIcon: Compass },
};

export function AppDialogs() {
  const t = useT();
  const [open, setOpen] = useState<AppDialogDetail | null>(null);
  const kind = open?.kind ?? null;
  const place = open?.place ?? "";
  useEffect(() => {
    const on = (e: Event) => setOpen((e as CustomEvent<AppDialogDetail>).detail);
    window.addEventListener(APP_DIALOG_EVENT, on);
    return () => window.removeEventListener(APP_DIALOG_EVENT, on);
  }, []);
  const close = () => setOpen(null);
  const title = kind ? t(`guest.appAsk.${kind}Title`, { place }) : "";
  return (
    <LocalDialog open={kind !== null} onClose={close} ariaLabel={title} fit>
      <div className="relative flex min-h-0 flex-col overflow-y-auto" data-app-dialog={kind ?? undefined}>
        {kind ? <AskInApp kind={kind} place={place} title={title} onClose={close} /> : null}
      </div>
    </LocalDialog>
  );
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
      <CloseButton onClick={onClose} className="bg-white" />
      <div className="relative h-[104px] shrink-0 bg-[#fbe7ef]">
        {place ? (
          <span className="absolute top-[18px] left-6 max-w-[calc(100%-96px)] truncate rounded-full bg-white px-3 py-1.5 text-[13px] font-bold text-[#85043c]">
            {place}
          </span>
        ) : null}
        <span className="absolute -bottom-6 left-6 flex size-[52px] items-center justify-center rounded-2xl border-[3px] border-white bg-[#940543] text-white">
          <Icon aria-hidden className="size-6" strokeWidth={2} />
        </span>
      </div>
      <div className="flex flex-col gap-4 px-6 pt-10 pb-6">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-2xl leading-7 font-extrabold tracking-[-0.02em] text-[#171717]">{title}</h2>
          <p className="text-[15px] leading-[22px] text-[#5c5c5c]">{t(`guest.appAsk.${kind}Line`, { place })}</p>
        </div>
        <div className="flex items-start gap-3 rounded-2xl bg-[#f6f6f4] p-3.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-white text-[#171717]">
            <FeatureIcon aria-hidden className="size-[19px]" strokeWidth={2} />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="text-[15px] font-bold text-[#171717]">{t(`guest.apps.listing.${feature}.title`)}</span>
            <span className="text-sm leading-5 text-[#5c5c5c]">{t(`guest.apps.listing.${feature}.line`)}</span>
          </span>
        </div>
        <StorePills />
        <QrRow />
      </div>
    </>
  );
}
