"use client";

import { Star } from "lucide-react";
import { cn } from "../lib/cn";
import { usePlaceProfileT } from "../i18n";

// Google's yellow for the earned stars, a pale grey for the rest (Pato,
// MESITA-2916: "use yellow here ... all gray just feels weird"). Every empty
// star is filled grey, so a 1★ review still draws five stars, never a gap.
export function StarRow({ rating }: { rating: number }) {
  const t = usePlaceProfileT();
  return (
    <div
      className="flex items-center gap-0.5"
      role="img"
      aria-label={t("wordOutOf5Stars", { rating })}
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <Star
          key={i}
          aria-hidden
          className={cn(
            "h-4 w-4",
            i < rating ? "fill-ds-mark-google-yellow" : "fill-muted-foreground/25",
          )}
          strokeWidth={0}
        />
      ))}
    </div>
  );
}

export function Quote({
  text,
  truncated,
  onExpand,
}: {
  text: string;
  truncated: boolean;
  onExpand?: () => void;
}) {
  const t = usePlaceProfileT();
  return (
    <div className="flex flex-col gap-1">
      <p
        className={cn(
          "text-foreground text-ds-subhead leading-snug",
          truncated && "line-clamp-4",
        )}
      >
        {text}
      </p>
      {onExpand && (
        <button
          type="button"
          onClick={onExpand}
          className="text-foreground min-h-11 self-start text-ds-subhead font-semibold hover:underline"
        >
          {t("wordReadMore")}
        </button>
      )}
    </div>
  );
}
