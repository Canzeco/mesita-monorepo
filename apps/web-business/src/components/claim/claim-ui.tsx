// The claim's shared pieces (MESITA-3148's grey panel, its buttons, the
// server's error words), used by ClaimForm, CodeStep and ManualStep.

import type { TFunction } from "i18next";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const ERROR_KEY: Record<string, string> = {
  too_many_requests: "claim.tooManyRequests",
  too_many_calls: "claim.tooManyCalls",
  claimed: "claim.claimed",
  join_declined: "claim.joinDeclined",
  join_limit: "claim.joinLimit",
};

/** The server's refusal in the owner's words, or `fallback` for a code with none. */
export function claimErrorWords(t: TFunction, code: string | null | undefined, fallback: string): string {
  return code && ERROR_KEY[code] ? t(ERROR_KEY[code]) : fallback;
}

export const PRIMARY =
  "bg-action-business text-action-business-foreground inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-ds-subhead font-semibold transition-opacity hover:opacity-90 disabled:opacity-50";
export const QUIET_LINK = "text-muted-foreground hover:text-foreground text-ds-subhead transition-colors";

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
          tone === "done" ? "bg-ds-status-green text-ds-status-green-ink" : tone === "warn" ? "bg-ds-status-amber text-ds-status-amber-ink" : "bg-card text-foreground shadow-ds-card",
        )}
      >
        <Icon className="size-5" aria-hidden />
      </span>
      <h3 className="text-ds-callout font-semibold tracking-tight">{title}</h3>
      {children}
    </section>
  );
}
