import { ReceiptText } from "lucide-react";

import { PushLink } from "@/components/consumer/nav/PushLink";
import { href } from "@/lib/routes/href";

// THE TICKETS SHORTCUT (Pato, 2026-11-14, MESITA-3891): the Pay header's
// right-hand button, opening Me › Tickets (every visit, voucher, gift and
// refund), pushed with Back. A receipt glyph and the word "Tickets", no ›
// (MESITA-4598), on the title strips' light grey with black ink (MESITA-4614).
// Reads nothing: the page and its loading frame draw it.
export function TicketsShortcut() {
  return (
    <PushLink
      href={href("meTicketsVisits")}
      className="bg-muted text-foreground hover:bg-foreground/15 flex h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl px-1 text-base font-semibold"
      data-tickets-shortcut
    >
      <ReceiptText className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
      Tickets
    </PushLink>
  );
}
