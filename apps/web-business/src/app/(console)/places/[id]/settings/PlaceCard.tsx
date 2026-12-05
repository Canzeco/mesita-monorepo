"use client";

// Settings' Place card (MESITA-3171): whether guests see the place, and your
// role on it with how you proved it. A label and its value per row, the label
// above the value on a phone and beside it from sm (MESITA-5805). Visibility
// is a status box: green while guests see the place, amber when Mesita hid it.

import { Card } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

const ROW = "flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-baseline sm:gap-4 sm:px-6";
const LABEL = "text-muted-foreground shrink-0 sm:w-24";
const METHODS = new Set(["phone_match", "phone_code", "review"]);

export function PlaceCard({
  listed,
  manager,
}: {
  listed: boolean;
  manager: { role: "owner" | "editor"; method: string } | null;
}) {
  const t = useT();
  return (
    <Card className="flex flex-col p-0 sm:p-0">
      <h2 className="px-5 pt-4 pb-1 font-semibold sm:px-6">Place</h2>
      <ul className="divide-border divide-y">
        <li className={ROW}>
          <span className={LABEL}>Visibility</span>
          <span>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs leading-none font-semibold",
                listed ? "bg-status-green text-status-green-foreground" : "bg-status-amber text-status-amber-foreground",
              )}
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {listed ? t("general.visible") : t("general.hidden")}
            </span>
          </span>
        </li>
        {manager ? (
          <li className={ROW}>
            <span className={LABEL}>Your role</span>
            <span className="min-w-0">
              <span className="font-medium">{manager.role === "editor" ? "Editor" : "Owner"}</span>
              <span className="text-muted-foreground">
                {" · "}
                {t("general.because", { how: t(`general.method_${METHODS.has(manager.method) ? manager.method : "other"}`) })}
              </span>
            </span>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}
