"use client";

// THE FAILED LOAD (split from SearchClient.tsx, MESITA-7206): under the bar
// when consumer-places-list failed for this view, with its Try again.

import { buttonLook } from "@/components/ui/button";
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
        className={cn(ERROR_BOX_CLASS, "rounded-ds-md w-full backdrop-blur")}
      >
        {t("guest.search.areaFailed")}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className={buttonLook("primary", { size: "small" })}
      >
        <RotateCw aria-hidden />
        {t("guest.search.tryAgain")}
      </button>
    </div>
  );
}
