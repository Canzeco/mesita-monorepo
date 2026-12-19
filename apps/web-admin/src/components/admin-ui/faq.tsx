import { ChevronDown, CircleHelp } from "lucide-react";
import { SectionCard } from "./card";
import { cn } from "./cn";
import { FOCUS_RING_CLASS } from "./classes";

export type Faq = { q: string; a: React.ReactNode };

/**
 * The page's FAQs: its last card, always in view, with each answer closed until
 * its question is pressed (Pato, 2026-12-18, MESITA-7449: "toggle dropdown, not
 * always visible"). Only `ConfigPageLayout` draws it, so a page cannot leave it
 * out or put it elsewhere (MESITA-7374). Native <details>: no JS state.
 */
export function FaqCard({ faqs }: { faqs: readonly Faq[] }) {
  return (
    <SectionCard id="s-faqs" icon={<CircleHelp />} title="FAQs" className="scroll-mt-20">
      <div className="divide-border -my-2 divide-y">
        {faqs.map((item) => (
          <details key={item.q} className="group">
            <summary
              className={cn(
                "text-foreground flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 rounded-sm py-3 text-sm font-medium [&::-webkit-details-marker]:hidden",
                FOCUS_RING_CLASS,
              )}
            >
              {item.q}
              <ChevronDown aria-hidden className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
            </summary>
            <div className="text-muted-foreground flex flex-col gap-2 pb-4 text-sm leading-relaxed">{item.a}</div>
          </details>
        ))}
      </div>
    </SectionCard>
  );
}
