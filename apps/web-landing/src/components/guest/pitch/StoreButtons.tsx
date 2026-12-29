"use client";

import { useState, type ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { AndroidMark, AppleMark } from "./store-marks";

const PILL =
  "bg-ds-ink text-ds-on-dark focus-visible:ring-ds-ink active:opacity-ds-pressed flex h-[50px] min-w-[150px] cursor-pointer items-center justify-center gap-2 rounded-full px-4 text-[17px] leading-[22px] font-semibold whitespace-nowrap transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2";

/** A store's button. Before the app is in that store it opens nothing and
 *  says so when pressed (MESITA-8127). */
function Store({
  href,
  mark,
  label,
}: {
  href: string | null;
  mark: ReactNode;
  label: string;
}) {
  const t = useT();
  const [soon, setSoon] = useState(false);
  if (href)
    return (
      <a href={href} className={PILL} data-store-button="live">
        {mark}
        {label}
      </a>
    );
  return (
    <button
      type="button"
      onClick={() => setSoon(true)}
      onBlur={() => setSoon(false)}
      className={PILL}
      data-store-button="soon"
    >
      {mark}
      <span aria-live="polite">{soon ? t("guest.mesita.soon") : label}</span>
    </button>
  );
}

/** An app's two store buttons (lib/app-stores.ts). */
export function StoreButtons({
  apple,
  play,
}: {
  apple: string | null;
  play: string | null;
}) {
  return (
    <>
      <Store href={apple} mark={<AppleMark />} label="App Store" />
      <Store href={play} mark={<AndroidMark />} label="Google Play" />
    </>
  );
}
