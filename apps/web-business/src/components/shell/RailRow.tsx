import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { Row } from "./shell-menu";
import { word } from "@/i18n/word";

/** Every menu row is one size (Pato, MESITA-3153: "standardized on sizes";
 *  2026-12-20, MESITA-7500: "fix size details"): 44px tall at every width, a
 *  20px icon in one column, 15px words (48, 24 and 16 before, MESITA-7465). */
export const RAIL_ROW = "text-foreground flex h-11 shrink-0 items-center gap-3 rounded-[0.625rem] px-3 text-[0.9375rem] transition-colors";

export function RailRow({ row }: { row: Row }) {
  const RowIcon = row.icon;
  const inner = (
    <>
      <span className="flex w-5 shrink-0 justify-center">
        {row.face ? (
          // The account by its initials, never its photo (MESITA-7453).
          <span className="bg-(--brand-pink-100) text-(--brand-pink-deep) grid size-6 shrink-0 place-items-center rounded-full text-[0.625rem] font-bold" aria-hidden>
            {row.face}
          </span>
        ) : (
          // Thin, and bold on the open page, as Instagram draws it; the open
          // row is also one step lighter (MESITA-7500).
          <RowIcon size={20} weight={row.active ? "bold" : "regular"} aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate">{row.label}</span>
      {row.live ? (
        <span className="bg-(--rail-news) text-(--rail-news-foreground) inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-xs font-bold tabular-nums" aria-hidden>
          {row.live}
        </span>
      ) : null}
      {/* A pink pill with ink words on the dark menu (MESITA-7500). */}
      {row.badge ? <span className="bg-(--rail-news) text-(--rail-news-foreground) shrink-0 rounded-full px-2.5 py-[0.1875rem] text-xs font-semibold">{row.badge}</span> : null}
      {row.locked ? <LockSimpleIcon size={16} weight="bold" className="text-muted-foreground shrink-0" aria-hidden /> : null}
      {row.dot ? <span className="bg-muted-foreground size-1.5 shrink-0 rounded-full" aria-hidden /> : null}
    </>
  );
  if (!row.href) {
    return (
      <span aria-disabled title={word("tabs.label.chooseAPlaceFirst", { label: row.label })} className={cn(RAIL_ROW, "cursor-default opacity-40")}>
        {inner}
      </span>
    );
  }
  return (
    <Link
      href={row.href}
      // No browser tooltip that only repeats the row's own label
      // (MESITA-6302): only a dot's news earns one.
      title={row.dot ? `${row.label}: ${row.dot}` : undefined}
      aria-label={row.locked ? word("tabs.label.locked", { label: row.label }) : row.dot ? `${row.label}: ${row.dot}` : row.badge ? `${row.label}: ${row.badge}` : row.live ? word("tabs.label.live", { label: row.label, live: row.live }) : row.label}
      aria-current={row.active ? "page" : undefined}
      className={cn(RAIL_ROW, "hover:bg-muted/60", row.active && "bg-muted font-semibold")}
    >
      {inner}
    </Link>
  );
}
