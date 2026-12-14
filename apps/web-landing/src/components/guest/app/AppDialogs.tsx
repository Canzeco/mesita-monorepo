"use client";

import { useEffect, useState } from "react";
import { Store, X } from "lucide-react";
import { Yum } from "@/components/guest/icons/yum";
import { useT } from "@/i18n/useT";
import { AppQr } from "../AppQr";
import { StoreBoxes } from "../AppDownload";
import { LocalDialog } from "../home/LocalDialog";
import { APP_DIALOG_EVENT, type AppDialogDetail } from "./open-app-dialogs";

// GET THE APP AND REFERRALS ARE MODALS (MESITA-6664, Pato on the /app page:
// "referrals make a modal ... get an app make a modal"). One floating card
// over the page: a plum top with the words and the two store boxes, then a
// white foot (the QR for Get the app, where the code lives for Referrals).
// /app stays a page: the QR's address, the phone's App tab and the hand-offs.
export function AppDialogs() {
  const t = useT();
  const [open, setOpen] = useState<AppDialogDetail | null>(null);
  const kind = open?.kind ?? null;
  const place = open?.place ?? "";
  useEffect(() => {
    const on = (e: Event) =>
      setOpen((e as CustomEvent<AppDialogDetail>).detail);
    window.addEventListener(APP_DIALOG_EVENT, on);
    return () => window.removeEventListener(APP_DIALOG_EVENT, on);
  }, []);
  const close = () => setOpen(null);
  const referrals = kind === "referrals";
  // RESERVE AND DISCOUNTS ASK FOR THE APP (MESITA-6690, Pato: "the red and
  // green must ask you to use the app in an special modal"): the same card,
  // its words naming the place and what the app does there.
  const title = referrals
    ? t("home.banner.refTitle")
    : kind === "reserve"
      ? t("guest.appAsk.reserveTitle", { place })
      : kind === "discounts"
        ? t("guest.appAsk.discountsTitle", { place })
        : t("guest.getApp.title");
  const line = referrals
    ? t("guest.referralsDialog.deal")
    : kind === "reserve"
      ? t("guest.appAsk.reserveLine", { place })
      : kind === "discounts"
        ? t("guest.appAsk.discountsLine", { place })
        : t("guest.getApp.both");
  return (
    <LocalDialog open={kind !== null} onClose={close} ariaLabel={title} fit>
      <div
        className="flex min-h-0 flex-col overflow-y-auto"
        data-app-dialog={kind ?? undefined}
      >
        <div className="flex flex-col gap-4 bg-[var(--brand-pink-950)] p-5 text-white">
          <div className="flex items-start gap-2">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              {referrals ? (
                <p className="text-[13px] font-semibold text-white/85">
                  {t("home.banner.refEyebrow")}
                </p>
              ) : null}
              <h2 className="text-[26px] leading-[1.15] font-extrabold tracking-[-0.02em]">
                {title}
              </h2>
              <p className="text-[15px] leading-[1.4] text-white/85">{line}</p>
            </div>
            <button
              type="button"
              aria-label={t("guest.getApp.close")}
              onClick={close}
              className="-mt-1.5 -mr-1.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition outline-none hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white"
            >
              <X className="h-6 w-6" strokeWidth={2.25} aria-hidden />
            </button>
          </div>
          {/* TWO APPS (MESITA-6841, Pato 2026-12-13: "for get app create two
              sections, consumer app and business app"): Mesita, the guest's,
              then Mesita Business, each its name, its line and its own two
              stores. The reserve, discounts and referrals cards keep only
              Mesita's stores. */}
          {kind === "app" ? (
            <div className="flex flex-col gap-5" data-app-sides>
              {(
                [
                  {
                    app: "mesita",
                    Icon: Yum,
                    name: "consumerApp",
                    line: "consumerLine",
                  },
                  {
                    app: "business",
                    Icon: Store,
                    name: "businessApp",
                    line: "businessLine",
                  },
                ] as const
              ).map(({ app, Icon, name, line }) => (
                <section
                  key={app}
                  className="flex flex-col gap-2.5"
                  data-app-side={app}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className="h-[22px] w-[22px] shrink-0"
                      strokeWidth={2}
                      aria-hidden
                    />
                    <span className="flex min-w-0 flex-col">
                      <span className="text-[15px] font-bold">
                        {t(
                          app === "business"
                            ? "guest.apps.business"
                            : "guest.apps.mesita",
                        )}
                        <span className="font-semibold text-white/70">
                          {" "}
                          {/* The menu's own names (MESITA-6930). */}
                          · {t(`guest.nav.${name}`)}
                        </span>
                      </span>
                      <span className="text-[13px] leading-[1.4] text-white/85">
                        {t(`guest.apps.${line}`)}
                      </span>
                    </span>
                  </div>
                  <StoreBoxes app={app} className="grid gap-2" />
                </section>
              ))}
            </div>
          ) : (
            <StoreBoxes className="grid gap-2" />
          )}
        </div>
        {referrals ? (
          <p className="text-foreground p-5 text-[15px] leading-[1.4]">
            {t("guest.referralsDialog.where")}
          </p>
        ) : (
          <div className="hidden flex-col items-center gap-3 p-5 text-center md:flex">
            <AppQr size={148} />
            <p className="text-muted-foreground text-sm">
              {t("guest.apps.scan")}
            </p>
          </div>
        )}
      </div>
    </LocalDialog>
  );
}
