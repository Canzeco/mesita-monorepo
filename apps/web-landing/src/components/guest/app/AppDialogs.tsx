"use client";

import { useEffect, useState } from "react";
import {
  BadgePercent,
  CalendarCheck,
  Compass,
  Gift,
  Heart,
  type LucideIcon,
  Smartphone,
  Store,
} from "lucide-react";
import { Yum } from "@/components/guest/icons/yum";
import { useT } from "@/i18n/useT";
import { LocalDialog } from "../home/LocalDialog";
import { CloseButton, ModalHead, QrRow, Steps, StorePills } from "../modal/parts";
import { APP_DIALOG_EVENT, type AppDialogDetail, type AppDialogKind } from "./open-app-dialogs";

// THE APP MODALS (MESITA-6664; the Design canvas's Modals row, MESITA-6946).
// One white sheet each, the close top right:
// - Get the apps: the head, then a card per app (Mesita, Mesita Business,
//   MESITA-6841), each its name, its line and its two store pills; the QR
//   row from md.
// - Referrals: a wine top (Referrals, Earn 50%, the deal), three numbered
//   steps, where the code lives, the store pills.
// - Reserve, Discounts and Like (MESITA-6690) ask the guest to use the app
//   for that place: a wine top with the place's name and an icon, the title,
//   the line, the app's feature that does it (its listing words), the store
//   pills, the QR row.
// /app stays a page: the QR's address, the phone's App tab and the hand-offs.

const ASK: Record<
  Exclude<AppDialogKind, "app" | "referrals">,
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
  const title =
    kind === "referrals"
      ? t("home.banner.refTitle")
      : kind === "app" || kind === null
        ? t("guest.getApp.title")
        : t(`guest.appAsk.${kind}Title`, { place });
  return (
    <LocalDialog open={kind !== null} onClose={close} ariaLabel={title} fit>
      <div className="relative flex min-h-0 flex-col overflow-y-auto" data-app-dialog={kind ?? undefined}>
        {kind === "app" ? <GetApps onClose={close} /> : null}
        {kind === "referrals" ? <Referrals onClose={close} /> : null}
        {kind === "reserve" || kind === "discounts" || kind === "like" ? (
          <AskInApp kind={kind} place={place} title={title} onClose={close} />
        ) : null}
      </div>
    </LocalDialog>
  );
}

function GetApps({ onClose }: { onClose: () => void }) {
  const t = useT();
  const apps = [
    { app: "mesita", Icon: Yum, name: "guest.apps.mesita", kind: "consumerApp", line: "consumerLine" },
    { app: "business", Icon: Store, name: "guest.apps.business", kind: "businessApp", line: "businessLine" },
  ] as const;
  return (
    <>
      <CloseButton onClick={onClose} />
      <ModalHead Icon={Smartphone} title={t("guest.getApp.title")} line={t("guest.getApp.both")} />
      <div className="flex flex-col gap-3 px-6 pt-5 pb-6" data-app-sides>
        {apps.map(({ app, Icon, name, kind, line }) => (
          <section
            key={app}
            className="flex flex-col gap-3 rounded-[18px] border border-[#ececea] p-4"
            data-app-side={app}
          >
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#940543] text-white">
                <Icon aria-hidden className="size-[22px]" strokeWidth={2} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="text-base font-extrabold text-[#171717]">
                  {t(name)}
                  {/* The menu's own names (MESITA-6930). */}
                  <span className="font-medium text-[#5c5c5c]"> · {t(`guest.nav.${kind}`)}</span>
                </span>
                <span className="text-sm text-[#5c5c5c]">{t(`guest.apps.${line}`)}</span>
              </span>
            </div>
            <StorePills app={app} />
          </section>
        ))}
        <QrRow />
      </div>
    </>
  );
}

function Referrals({ onClose }: { onClose: () => void }) {
  const t = useT();
  const steps = (["share", "add", "earn"] as const).map((k) => ({
    title: t(`guest.referralsDialog.steps.${k}`),
    line: t(`guest.referralsDialog.steps.${k}Line`),
  }));
  return (
    <>
      <CloseButton onClick={onClose} dark />
      <div className="flex flex-col gap-2.5 bg-[#940543] px-6 pt-7 pb-6 text-white">
        <span className="flex size-12 items-center justify-center rounded-[14px] bg-white/15">
          <Gift aria-hidden className="size-6" strokeWidth={2} />
        </span>
        <p className="text-[13px] font-bold tracking-[0.05em] uppercase opacity-80">{t("home.banner.refEyebrow")}</p>
        <h2 className="text-[44px] leading-[44px] font-extrabold tracking-[-0.04em]">{t("home.banner.refTitle")}</h2>
        <p className="text-[15px] leading-[22px] opacity-90">{t("guest.referralsDialog.deal")}</p>
      </div>
      <div className="flex flex-col gap-[18px] px-6 pt-[22px] pb-6">
        <Steps rows={steps} />
        <p className="border-t border-[#ececea] pt-3.5 text-sm text-[#5c5c5c]">{t("guest.referralsDialog.where")}</p>
        <StorePills />
      </div>
    </>
  );
}

function AskInApp({
  kind,
  place,
  title,
  onClose,
}: {
  kind: "reserve" | "discounts" | "like";
  place: string;
  title: string;
  onClose: () => void;
}) {
  const t = useT();
  const { Icon, feature, FeatureIcon } = ASK[kind];
  return (
    <>
      <CloseButton onClick={onClose} dark />
      <div className="relative h-[104px] shrink-0 bg-[linear-gradient(135deg,#47071f,#940543)]">
        {place ? (
          <span className="absolute top-[18px] left-6 max-w-[calc(100%-96px)] truncate rounded-full bg-black/25 px-3 py-1.5 text-[13px] font-bold text-white">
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
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-white text-[#940543]">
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
