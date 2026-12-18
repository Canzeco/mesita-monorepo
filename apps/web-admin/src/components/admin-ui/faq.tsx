import { ChevronRight } from "lucide-react";
import { cn } from "./cn";
import { FOCUS_RING_CLASS, TOUCH_TARGET_CLASS } from "./classes";

export type Faq = { q: string; a: React.ReactNode };

const ROW_CLASS = cn(
  "text-foreground flex cursor-pointer list-none items-center gap-2 rounded-md text-sm font-medium [&::-webkit-details-marker]:hidden",
  FOCUS_RING_CLASS,
  TOUCH_TARGET_CLASS,
);

/**
 * The page's footer: its FAQs (MESITA-5232, MESITA-7431, Pato: "just as we
 * have the header … standardized and should be in a footer"). The header
 * band's twin at the foot of the pane, the same on every page: one closed row,
 * then each question opens on its own. Only `ConfigPageLayout` draws it, so a
 * page cannot leave it out or put it elsewhere. Plain <details>, so it renders
 * on the server. The negative margins undo `PageContainer`'s padding.
 */
export function PageFooter({ faqs }: { faqs: readonly Faq[] }) {
  return (
    <footer className="border-border bg-card -mx-4 mt-auto -mb-10 border-t px-4 py-3 sm:-mx-6 sm:-mb-14 sm:px-6 lg:-mx-8 lg:px-8">
      <details id="s-faqs" className="group/faqs">
        <summary className={ROW_CLASS}>
          <ChevronRight aria-hidden className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open/faqs:rotate-90" />
          Frequently asked questions
          <span className="text-muted-foreground font-normal tabular-nums">{faqs.length}</span>
        </summary>
        <div className="divide-border mt-2 flex flex-col divide-y">
          {faqs.map((item) => (
            <details key={item.q} className="group py-1">
              <summary className={ROW_CLASS}>
                <ChevronRight aria-hidden className="text-muted-foreground h-4 w-4 shrink-0 transition-transform group-open:rotate-90" />
                {item.q}
              </summary>
              <div className="text-muted-foreground flex max-w-3xl flex-col gap-2 pb-3 pl-6 text-sm leading-relaxed">
                {item.a}
              </div>
            </details>
          ))}
        </div>
      </details>
    </footer>
  );
}
