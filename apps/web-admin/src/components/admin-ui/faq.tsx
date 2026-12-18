import { ChevronRight, HelpCircle } from "lucide-react";
import { SectionCard } from "./card";
import { cn } from "./cn";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "./classes";

export type Faq = { q: string; a: React.ReactNode };

/**
 * FAQs (MESITA-5232, Pato: "create a FAQs … explain how certain things
 * work … one faqs for each admin subpage in CONFIGURATIONS"). The last card
 * on every Settings page. Each question opens on its own; all start
 * closed. Plain <details>, so it renders on the server.
 */
export function FaqCard({ items, folded }: { items: readonly Faq[]; /** One closed row until clicked (MESITA-7370). */ folded?: boolean }) {
  if (folded) {
    return (
      <details id="s-faqs" className="group border-border bg-card scroll-mt-20 rounded-3xl border px-6 py-3">
        <summary
          className={cn(
            "text-foreground flex cursor-pointer list-none items-center gap-2 rounded-md text-sm font-medium [&::-webkit-details-marker]:hidden",
            FOCUS_RING_CLASS,
            TOUCH_TARGET_CLASS,
          )}
        >
          <ChevronRight aria-hidden className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
          FAQs
          <span className="text-muted-foreground font-normal tabular-nums">{items.length}</span>
        </summary>
        <FaqList items={items} />
      </details>
    );
  }
  return (
    <SectionCard id="s-faqs" icon={<HelpCircle />} title="FAQs" className="scroll-mt-20">
      <FaqList items={items} />
    </SectionCard>
  );
}

function FaqList({ items }: { items: readonly Faq[] }) {
  return (
      <div className="divide-border mt-4 flex flex-col divide-y">
        {items.map((item) => (
          <details key={item.q} className="group py-1">
            <summary
              className={cn(
                "text-foreground flex cursor-pointer list-none items-center gap-2 rounded-md text-sm font-medium [&::-webkit-details-marker]:hidden",
                FOCUS_RING_CLASS,
                TOUCH_TARGET_CLASS,
              )}
            >
              <ChevronRight aria-hidden className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
              {item.q}
            </summary>
            <div className="text-muted-foreground flex max-w-3xl flex-col gap-2 pb-3 pl-6 text-sm leading-relaxed">
              {item.a}
            </div>
          </details>
        ))}
      </div>
  );
}
