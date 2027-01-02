"use client";

import { ArrowUpRight, X, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import {
  APP_STORE_URL,
  BUSINESS_APP_STORE_URL,
  BUSINESS_PLAY_STORE_URL,
  PLAY_STORE_URL,
} from "@/lib/app-stores";
import { cn } from "@/lib/utils";
import { AndroidMark, AppleMark } from "../pitch/store-marks";
import { AppQr } from "../AppQr";

// THE GUEST WEB'S MODAL PARTS (MESITA-6946, Pato on the Design canvas's
// Modals row: "now build all the modals in the guest app"). One system: a
// white sheet (LocalDialog), a round close top right, an icon tile, the
// title, one grey line, one main action. The pieces every modal shares.

/** The round close, top right; white on a dark or photo top. */
export function CloseButton({
  onClick,
  dark = false,
  className,
}: {
  onClick: () => void;
  dark?: boolean;
  className?: string;
}) {
  const t = useT();
  return (
    <button
      type="button"
      aria-label={t("guest.getApp.close")}
      onClick={onClick}
      className={cn(
        "absolute top-4 right-4 z-10 flex size-9 items-center justify-center rounded-full transition outline-none focus-visible:ring-2",
        dark
          ? "bg-ds-paper/15 text-ds-on-dark hover:bg-ds-paper/25 focus-visible:ring-ds-paper"
          : "bg-ds-fill text-ds-ink hover:bg-ds-fill-strong focus-visible:ring-ds-ink",
        className,
      )}
    >
      <X aria-hidden className="size-[18px]" strokeWidth={2.2} />
    </button>
  );
}

/** The icon tile, grey with a black icon. */
export function IconTile({
  Icon,
  className,
}: {
  Icon: LucideIcon;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "rounded-ds-md bg-ds-fill text-ds-ink flex size-12 shrink-0 items-center justify-center",
        className,
      )}
    >
      <Icon aria-hidden className="size-6" strokeWidth={2} />
    </span>
  );
}

/** The main action: 52px, black, full width (no wine, MESITA-6952). */
const PRIMARY =
  "flex h-[52px] w-full items-center justify-center gap-2 rounded-ds-md px-4 text-ds-callout font-bold transition outline-none hover:opacity-90 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60";
export const PRIMARY_INK = `${PRIMARY} bg-ds-ink text-ds-on-dark focus-visible:ring-ds-ink`;
export const PRIMARY_PINK = `${PRIMARY} bg-ds-tint text-ds-on-tint focus-visible:ring-ds-ink`;
/** The quiet second action: grey, full width. */
export const GHOST =
  "flex h-12 w-full items-center justify-center rounded-ds-md bg-ds-fill px-4 text-ds-subhead font-bold text-ds-ink transition outline-none hover:bg-ds-fill-strong focus-visible:ring-2 focus-visible:ring-ds-ink";

const PILL =
  "flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full bg-ds-ink px-3 text-ds-subhead font-bold whitespace-nowrap text-ds-on-dark";

function Pill({
  href,
  icon,
  label,
}: {
  href: string | null;
  icon: ReactNode;
  label: string;
}) {
  if (!href)
    return (
      <span role="link" aria-disabled="true" className={PILL} data-store-button>
        {icon}
        {label}
      </span>
    );
  return (
    <a
      href={href}
      className={`${PILL} focus-visible:ring-ds-ink transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2`}
      data-store-button
    >
      {icon}
      {label}
      <ArrowUpRight aria-hidden className="size-[13px]" strokeWidth={2.4} />
    </a>
  );
}

/** The two stores as black pills. Until a store address is set
 *  (lib/app-stores.ts, MESITA-6620; Pato sets it on launch day, MESITA-6443)
 *  a pill links nothing and never says Soon (MESITA-6828). */
export function StorePills({
  app = "mesita",
}: {
  app?: "mesita" | "business";
}) {
  const business = app === "business";
  return (
    <div className="flex gap-2" data-store-pills={app}>
      <Pill
        href={business ? BUSINESS_APP_STORE_URL : APP_STORE_URL}
        icon={<AppleMark />}
        label="App Store"
      />
      <Pill
        href={business ? BUSINESS_PLAY_STORE_URL : PLAY_STORE_URL}
        icon={<AndroidMark />}
        label="Google Play"
      />
    </div>
  );
}

/** The QR to mesita.ai/app and its line; from md only (a phone is the phone). */
export function QrRow() {
  const t = useT();
  return (
    <div className="rounded-ds-lg bg-ds-fill hidden items-center gap-4 p-3 md:flex">
      <AppQr size={56} className="p-2" />
      <p className="text-ds-muted text-ds-subhead">
        {t("guest.apps.scan")}
      </p>
    </div>
  );
}
