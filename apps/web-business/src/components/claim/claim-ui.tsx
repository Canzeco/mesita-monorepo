// The claim's shared pieces (MESITA-3148's grey panel, its buttons, the
// server's error words), used by ClaimForm, CodeStep and ManualStep.

import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const ERROR_KEY: Record<string, string> = {
  too_many_requests: "claim.tooManyRequests",
  too_many_calls: "claim.tooManyCalls",
  claimed: "claim.claimed",
  join_declined: "claim.joinDeclined",
  join_limit: "claim.joinLimit",
};

export const PRIMARY =
  "bg-action-business text-action-business-foreground inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50";
export const QUIET_LINK = "text-muted-foreground hover:text-foreground text-sm transition-colors";

/** What the owner typed for the hand check. It lives in ClaimForm, so a trip
 *  to the Call step and back keeps it (ManualStep unmounts on the way). */
export type ManualFields = { name: string; role: string; contact: string; note: string };

/** The grey panel each step sits in. */
export function Panel({ icon: Icon, tone = "muted", title, children }: { icon: LucideIcon; tone?: "muted" | "done" | "warn"; title: string; children: React.ReactNode }) {
  return (
    <section className="bg-muted/50 flex flex-col items-center gap-4 rounded-2xl px-5 py-6 text-center sm:px-8">
      <span
        className={cn(
          "flex size-12 items-center justify-center rounded-full",
          tone === "done" ? "bg-emerald-500/10 text-emerald-600" : tone === "warn" ? "bg-amber-500/10 text-amber-600" : "bg-card text-foreground shadow-sm",
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <h3 className="text-base font-semibold tracking-tight">{title}</h3>
      {children}
    </section>
  );
}
