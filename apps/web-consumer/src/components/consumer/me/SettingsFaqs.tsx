import { Fragment } from "react";
import { ChevronDown } from "lucide-react";
import { creditsHelp } from "@mesita/place-profile/lib/credits-help";
import { useLocale } from "@/i18n/useT";
import { RowDivider } from "@/components/consumer/me/settings-rows";

/** SETTINGS › FAQs (Pato, 2026-11-30, MESITA-5302: "in settings inside
 *  settings add a FAQs section in consumer"): one row per question; a tap
 *  opens its short answer in place. The words are place-profile's
 *  lib/credits-help, the phone's too, in the guest's language (MESITA-5923).
 *  No state, so the fallback draws it. */
export function SettingsFaqs() {
  const faqs = creditsHelp(useLocale()).faqs;
  return (
    <>
      {faqs.map((f, i) => (
        <Fragment key={i}>
          {i > 0 ? <RowDivider /> : null}
          <details className="group" data-settings-faq={i + 1}>
            <summary className="hover:bg-muted flex min-h-11 w-full cursor-pointer list-none items-center gap-3 px-4 py-3 text-left transition [&::-webkit-details-marker]:hidden">
              <span className="text-foreground min-w-0 flex-1 text-sm font-semibold">{f.q}</span>
              <ChevronDown className="text-muted-foreground h-4 w-4 shrink-0 transition group-open:rotate-180" aria-hidden />
            </summary>
            <p className="text-muted-foreground px-4 pb-3 text-sm leading-snug">{f.a}</p>
          </details>
        </Fragment>
      ))}
    </>
  );
}
