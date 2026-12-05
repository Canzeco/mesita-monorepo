"use client";

import { ChevronRight, Info, Utensils } from "lucide-react";
import { cn } from "../../lib/cn";
import { PLACE_BUTTON_CLASS, PLACE_BUTTON_ICON_CLASS, PLACE_EMPTY_ICON_CLASS } from "../../lib/ui";

import type { PlaceActions } from "../../actions";
import { inertButtonProps } from "../../actions";
import { menuSubtitle } from "../../lib/menu-url";
import { nutritionLine } from "../../lib/nutrition";
import type { PlaceDetail } from "../../place-detail";

import { usePlaceProfileT } from "../../i18n";
import { Box } from "./box";

// ── Menus ───────────────────────────────────────────────────────────────

// The Menu tab renders SoonScreen. This box stays for the stored files
// and is not mounted while that tab is Soon (Pato, 2026-10-16).
export function MenusBox({
  place,
  onOpenMenu,
}: {
  place: PlaceDetail;
  onOpenMenu?: PlaceActions["onOpenMenu"];
}) {
  // Sole occupant of the Menu tab, so it never returns null — a place with
  // no menus renders an explicit empty state instead of a blank tab.
  //
  // `place.products.menu` keeps its name: that is the column the row is read
  // from (places.products.menu). Storage vocabulary does not follow a label.
  // The file viewer stays in the consumer; this box only calls onOpenMenu.
  const t = usePlaceProfileT();
  const menus = place.products.menu;

  if (menus.length === 0) {
    return (
      <Box title="Menu" icon={Utensils} iconColor="text-muted-foreground">
        <div className="flex flex-col items-center gap-3 py-3 text-center">
          <span className={cn(PLACE_EMPTY_ICON_CLASS, "rounded-lg")}>
            <Utensils className="h-7 w-7" strokeWidth={2} />
          </span>
          <div className="flex flex-col gap-1">
            <p className="text-foreground text-sm font-semibold">
              {t("noMenuTitle")}
            </p>
            <p className="text-muted-foreground text-xs leading-snug">
              {t("noMenuLine")}
            </p>
          </div>
        </div>
      </Box>
    );
  }
  return (
    <>
      <Box title="Menu" icon={Utensils} iconColor="text-muted-foreground">
        <div className="flex items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2">
          <Info
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            strokeWidth={2.25}
          />
          <p className="type-body leading-snug font-semibold text-foreground">
            {t("menuReference")}
          </p>
        </div>
        {menus.map((m) => (
          <ProductRow
            key={`${m.name}-${m.url}`}
            product={m}
            onView={onOpenMenu ? () => onOpenMenu(m) : undefined}
          />
        ))}
      </Box>
    </>
  );
}

function ProductRow({
  product,
  onView,
}: {
  product: PlaceDetail["products"]["menu"][number];
  onView?: () => void;
}) {
  const facts = nutritionLine(product.nutrition);
  return (
    <div className="bg-background flex items-center gap-3 rounded-lg p-3">
      <div className="bg-muted flex h-9 w-9 items-center justify-center rounded-lg">
        <Utensils className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="font-sans truncate text-base font-semibold">
          {product.name}
        </p>
        {facts ? (
          <p className="truncate text-xs tabular-nums">{facts}</p>
        ) : null}
        <p className="text-muted-foreground truncate text-xs">
          {menuSubtitle({
            kind: product.kind,
            pages: product.pages,
            updated_label: product.updated_label,
          })}
        </p>
      </div>
      <button
        type="button"
        {...(onView ? { onClick: onView } : inertButtonProps(false))}
        className={cn(PLACE_BUTTON_CLASS, "bg-foreground text-paper")}
      >
        View
        <ChevronRight className={PLACE_BUTTON_ICON_CLASS} />
      </button>
    </div>
  );
}
