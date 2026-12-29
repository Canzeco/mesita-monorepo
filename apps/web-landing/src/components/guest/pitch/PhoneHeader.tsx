"use client";

import { useT } from "@/i18n/useT";
import { PhoneMesitaHeader } from "../BrandHeader";
import { openContact } from "../shell/contact";

/** The phone's Mesita header on the Mesita page and its theses, with Contact
 *  at its right; from lg the top bar holds it. */
export function PhoneHeader() {
  const t = useT();
  return (
    <PhoneMesitaHeader>
      <button
        type="button"
        onClick={() => openContact()}
        className="text-ds-on-dark focus-visible:ring-ds-pink-200 flex h-11 cursor-pointer items-center rounded-full px-3 text-[15px] leading-5 font-semibold whitespace-nowrap outline-none focus-visible:ring-2"
        data-phone-contact
      >
        {t("place.page.contact")}
      </button>
    </PhoneMesitaHeader>
  );
}
