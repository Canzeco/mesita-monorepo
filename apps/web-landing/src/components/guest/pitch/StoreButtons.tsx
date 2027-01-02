"use client";

import { buttonLook } from "@/components/ui/button";
import { useState, type ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { AndroidMark, AppleMark } from "./store-marks";

const STORE = buttonLook("tinted", { full: true, className: "px-1" });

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
      <a href={href} className={STORE} data-store-button="live">
        {mark}
        {label}
      </a>
    );
  return (
    <button
      type="button"
      onClick={() => setSoon(true)}
      onBlur={() => setSoon(false)}
      className={STORE}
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
