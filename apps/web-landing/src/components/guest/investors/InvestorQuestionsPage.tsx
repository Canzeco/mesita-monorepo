"use client";

import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { Faq } from "../Faq";
import { H2, PAGE, WRAP } from "../pitch/look";
import { BackToInvestors } from "./parts";

/** /investors/questions (MESITA-8114): the investors' questions, on a page of
 *  their own that the hero of /investors opens. */
export function InvestorQuestionsPage() {
  const t = useT();
  return (
    <div className={PAGE} data-investors-questions>
      <div className={cn(WRAP, "pt-4 lg:pt-6")}>
        <BackToInvestors />
      </div>
      <section className={cn(WRAP, "max-w-[840px] pt-6 pb-20 lg:pb-32")}>
        <h1 className={cn(H2, "mb-9 text-center lg:mb-14")}>
          {t("guest.apps.investors.faq.title")}
        </h1>
        <Faq page="investors" />
      </section>
    </div>
  );
}
