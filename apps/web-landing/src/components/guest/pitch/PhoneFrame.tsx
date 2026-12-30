"use client";

import Image from "next/image";
import { useLocale } from "@/i18n/useT";
import { cn } from "@/lib/utils";

/** The screens, each in a whole iPhone's shape, 1206 by 2622
 *  (public/guest/screens/). The Wallet is shot from the app, one file a
 *  language (`<file>-<en|es>.webp`). The two websites are one file each,
 *  English in both languages (MESITA-8144): a place's page on mesita.ai,
 *  shot from the site, and the portal's Prepayments, drawn. */
const SCREENS = {
  wallet: { file: "mesita-wallet", perLanguage: true },
  web: { file: "mesita-web-phone", perLanguage: false },
  portal: { file: "portal-phone", perLanguage: false },
} as const;

/** AN IPHONE AROUND A REAL SCREEN, drawn in CSS. Every measure is a multiple
 *  of `--u` (10px at full size), so a caller sizes the phone by setting it in
 *  `className`: 9px is a phone 373px wide. */
export function PhoneFrame({
  screen,
  label,
  className,
}: {
  screen: keyof typeof SCREENS;
  /** What a screen reader says. */
  label: string;
  className?: string;
}) {
  const language = useLocale() === "es-MX" ? "es" : "en";
  return (
    <div
      className={cn(
        "relative h-[calc(var(--u)*87.2)] w-[calc(var(--u)*41.4)] flex-none rounded-[calc(var(--u)*6.6)] bg-[linear-gradient(135deg,#4b4346,#1d181a_22%,#0c090a_70%,#3f383a)] p-[calc(var(--u)*1.2)] shadow-[inset_0_0_0_2px_#6d6467,inset_0_0_0_5px_#0a0708,0_2px_4px_rgba(26,7,8,0.2),0_60px_90px_-36px_rgba(26,7,8,0.42)]",
        // The side buttons: volume at the left, power at the right.
        "before:absolute before:top-[calc(var(--u)*18)] before:-left-[3px] before:h-[calc(var(--u)*14)] before:w-[3px] before:rounded-l-[3px] before:bg-[linear-gradient(#3a3335_44%,transparent_44%_56%,#3a3335_56%)]",
        "after:absolute after:top-[calc(var(--u)*21.4)] after:-right-[3px] after:h-[calc(var(--u)*9.8)] after:w-[3px] after:rounded-r-[3px] after:bg-[#3a3335]",
        className,
      )}
      data-phone={screen}
    >
      <div className="bg-ds-fill relative size-full overflow-hidden rounded-[calc(var(--u)*5.4)]">
        <Image
          src={`/guest/screens/${SCREENS[screen].file}${SCREENS[screen].perLanguage ? `-${language}` : ""}.webp`}
          alt={label}
          fill
          sizes="390px"
          className="object-cover object-top"
        />
      </div>
    </div>
  );
}
