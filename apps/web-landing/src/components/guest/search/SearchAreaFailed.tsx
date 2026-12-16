"use client";

// THE FAILED LOAD (split from SearchClient.tsx, MESITA-7206): under the bar
// when consumer-places-list failed for this view, with its Try again.

import { RotateCw } from "lucide-react";

import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

export function SearchAreaFailed({ onRetry }: { onRetry: () => void }) {
  const t = useT();
  return (
    <div className="flex flex-col items-center gap-2">
      <p
        role="alert"
        className={cn(
          ERROR_BOX_CLASS,
          "w-full rounded-xl backdrop-blur",
        )}
      >
        {t("guest.search.areaFailed")}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="text-foreground border-border bg-card hover:bg-muted inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition active:scale-[0.98]"
      >
        <RotateCw className="h-3.5 w-3.5" aria-hidden />
        {t("guest.search.tryAgain")}
      </button>
    </div>
  );
}
