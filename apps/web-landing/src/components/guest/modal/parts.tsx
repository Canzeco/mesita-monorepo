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
import { AndroidMark, AppleMark } from "../AppListing";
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
          ? "bg-white/15 text-white hover:bg-white/25 focus-visible:ring-white"
          : "bg-[#f2f2f0] text-[#171717] hover:bg-[#e8e8e5] focus-visible:ring-[#171717]",
        className,
      )}
    >
      <X aria-hidden className="size-[18px]" strokeWidth={2.2} />
    </button>
  );
}

/** The icon tile, pink with a wine icon. */
export function IconTile({ Icon, className }: { Icon: LucideIcon; className?: string }) {
  return (
    <span
      className={cn(
        "flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-[#fef2f4] text-[#940543]",
        className,
      )}
    >
      <Icon aria-hidden className="size-6" strokeWidth={2} />
    </span>
  );
}

/** The head: the icon tile, an optional tag, the title and one line. Room
 *  on the right for the close. */
export function ModalHead({
  Icon,
  title,
  line,
  tag,
}: {
  Icon?: LucideIcon;
  title: ReactNode;
  line?: ReactNode;
  tag?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3.5 px-6 pt-6">
      {Icon ? <IconTile Icon={Icon} /> : null}
      <div className="flex flex-col gap-1.5 pr-10">
        {tag}
        <h2 className="text-2xl leading-7 font-extrabold tracking-[-0.02em] text-[#171717]">{title}</h2>
        {line ? <p className="text-[15px] leading-[22px] text-[#5c5c5c]">{line}</p> : null}
      </div>
    </div>
  );
}

/** The main action: 52px, wine (or black), full width. */
export const PRIMARY =
  "flex h-[52px] w-full items-center justify-center gap-2 rounded-[14px] px-4 text-base font-bold text-white transition outline-none hover:opacity-90 active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-60";
export const PRIMARY_WINE = `${PRIMARY} bg-[#940543] focus-visible:ring-[#940543]`;
export const PRIMARY_INK = `${PRIMARY} bg-[#171717] focus-visible:ring-[#171717]`;
/** The quiet second action: grey, full width. */
export const GHOST =
  "flex h-12 w-full items-center justify-center rounded-[14px] bg-[#f2f2f0] px-4 text-[15px] font-bold text-[#171717] transition outline-none hover:bg-[#e8e8e5] focus-visible:ring-2 focus-visible:ring-[#171717]";

const PILL =
  "flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-[#171717] px-3 text-sm font-bold whitespace-nowrap text-white";

function Pill({ href, icon, label }: { href: string | null; icon: ReactNode; label: string }) {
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
      className={`${PILL} transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#171717] focus-visible:ring-offset-2`}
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
export function StorePills({ app = "mesita" }: { app?: "mesita" | "business" }) {
  const business = app === "business";
  return (
    <div className="flex gap-2" data-store-pills={app}>
      <Pill href={business ? BUSINESS_APP_STORE_URL : APP_STORE_URL} icon={<AppleMark />} label="App Store" />
      <Pill href={business ? BUSINESS_PLAY_STORE_URL : PLAY_STORE_URL} icon={<AndroidMark />} label="Google Play" />
    </div>
  );
}

/** The QR to mesita.ai/app and its line; from md only (a phone is the phone). */
export function QrRow() {
  const t = useT();
  return (
    <div className="hidden items-center gap-3.5 rounded-2xl bg-[#f6f6f4] p-3 md:flex">
      <AppQr size={56} className="p-1.5" />
      <p className="text-sm leading-5 text-[#5c5c5c]">{t("guest.apps.scan")}</p>
    </div>
  );
}

/** Numbered steps: a pink disc, the step, its line. */
export function Steps({ rows }: { rows: readonly { title: string; line: string }[] }) {
  return (
    <ol className="flex flex-col gap-3.5">
      {rows.map(({ title, line }, i) => (
        <li key={title} className="flex items-start gap-3">
          <span className="flex size-[26px] shrink-0 items-center justify-center rounded-full bg-[#fef2f4] text-[13px] font-extrabold text-[#940543]">
            {i + 1}
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-[15px] font-bold text-[#171717]">{title}</span>
            <span className="text-sm leading-5 text-[#5c5c5c]">{line}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
