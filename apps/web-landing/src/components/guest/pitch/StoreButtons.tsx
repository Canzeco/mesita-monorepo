"use client";

import type { ReactNode } from "react";
import { useT } from "@/i18n/useT";
import { AndroidMark, AppleMark } from "./store-marks";
import { INK_BUTTON } from "./look";

function Store({
  href,
  mark,
  label,
}: {
  href: string;
  mark: ReactNode;
  label: string;
}) {
  return (
    <a href={href} className={INK_BUTTON} data-store-button>
      {mark}
      {label}
    </a>
  );
}

/** An app's store buttons, each only once its address is set
 *  (lib/app-stores.ts); nothing until then. */
export function StoreButtons({
  apple,
  play,
}: {
  apple: string | null;
  play: string | null;
}) {
  const t = useT();
  return (
    <>
      {apple ? (
        <Store
          href={apple}
          mark={<AppleMark />}
          label={t("guest.apps.platform.iphone")}
        />
      ) : null}
      {play ? (
        <Store
          href={play}
          mark={<AndroidMark />}
          label={t("guest.apps.platform.android")}
        />
      ) : null}
    </>
  );
}
