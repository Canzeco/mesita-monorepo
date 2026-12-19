import { CircleHelp } from "lucide-react";
import { SectionCard } from "./card";
import { cn } from "./cn";
import { INSET_CLASS } from "./classes";

export type Faq = { q: string; a: React.ReactNode };

/**
 * The page's FAQs: its last card, one box a question with the answer showing
 * (Pato, 2026-12-18, MESITA-7448: "put faqs in normal boxes, not as hidden
 * footers"). Only `ConfigPageLayout` draws it, so a page cannot leave it out
 * or put it elsewhere (MESITA-7374). CSS columns, not a grid: answers differ
 * in length, and a grid would leave holes under the short ones.
 */
export function FaqCard({ faqs }: { faqs: readonly Faq[] }) {
  return (
    <SectionCard id="s-faqs" icon={<CircleHelp />} title="FAQs" className="scroll-mt-20">
      <div className="-mb-3 gap-3 lg:mb-0 lg:columns-2">
        {faqs.map((item) => (
          <section key={item.q} className={cn(INSET_CLASS, "mb-3 break-inside-avoid")}>
            <h3 className="text-foreground text-sm font-semibold">{item.q}</h3>
            <div className="text-muted-foreground mt-2 flex flex-col gap-2 text-sm leading-relaxed">{item.a}</div>
          </section>
        ))}
      </div>
    </SectionCard>
  );
}
