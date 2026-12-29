"use client";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Faq } from "../Faq";
import { H2, WRAP } from "./look";

/** Frequently asked questions, at the foot of an app page. */
export function Questions({ page }: { page: "consumer" | "business" }) {
  const t = useT();
  return (
    <section
      id="questions"
      className={cn(
        WRAP,
        "max-w-[840px] scroll-mt-14 py-[72px] pb-20 lg:scroll-mt-[72px] lg:pt-28 lg:pb-32",
      )}
      data-guest-questions
    >
      <h2 className={cn(H2, "mb-9 text-center lg:mb-14")}>
        {t("guest.apps.listing.faq.title")}
      </h2>
      <Faq page={page} />
    </section>
  );
}
