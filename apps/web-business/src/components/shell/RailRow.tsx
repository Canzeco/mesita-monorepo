import Link from "next/link";
import { cn } from "@/lib/utils";
import type { Row } from "./shell-menu";
import { word } from "@/i18n/word";

/** Every menu row is one size (Pato, MESITA-3153: "standardized on sizes";
 *  2026-12-20, MESITA-7500: "fix size details"; MESITA-7559: "a bit bigger…
 *  i feel them too small"): 48px tall at every width, a 22px icon in a 24px
 *  column, 17px words, the design system's body (44, 20 and 15 before).
 *  Drawn as the system's WebNav links (MESITA-7626): a capsule, `on-dark-muted`
 *  words, the open page a `pink-950` capsule with `pink-200` words.
 *  What a row wears on its right edge is one size too (MESITA-7671): a 20px
 *  pill in the 12px semibold caption (a count, "Activate"), the boxes' 16px
 *  chevron, an 8px dot. */
export const RAIL_ROW = "flex h-12 shrink-0 items-center gap-ds-md rounded-ds-full px-ds-md text-ds-body transition-colors";

export function RailRow({ row }: { row: Row }) {
  const RowIcon = row.icon;
  const inner = (
    <>
      <span className="flex w-6 shrink-0 justify-center">
        {/* Thin, and bold on the open page, as Instagram draws it; the open
            row is also one step lighter (MESITA-7500). */}
        <RowIcon size={22} weight={row.active ? "bold" : "regular"} aria-hidden />
      </span>
      <span className="min-w-0 flex-1 truncate">{row.label}</span>
      {row.live ? (
        <span className="bg-(--rail-news) text-(--rail-news-foreground) inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-ds-full px-ds-xs text-ds-caption-1 font-semibold tabular-nums" aria-hidden>
          {row.live}
        </span>
      ) : null}
      {/* A pink pill with ink words on the dark menu (MESITA-7500). */}
      {row.badge ? <span className="bg-(--rail-news) text-(--rail-news-foreground) inline-flex h-5 shrink-0 items-center rounded-ds-full px-ds-sm text-ds-caption-1 font-semibold">{row.badge}</span> : null}
      {/* Coming soon: grey, since it is no news and asks for nothing (MESITA-8162). */}
      {row.soon ? <span className="text-ds-on-dark-muted inline-flex h-5 shrink-0 items-center rounded-ds-full bg-white/12 px-ds-sm text-ds-caption-1 font-semibold">{word("tabs.label.soon")}</span> : null}
      {row.dot ? <span className="bg-ds-tint size-2 shrink-0 rounded-ds-full" aria-hidden /> : null}
    </>
  );
  if (!row.href) {
    return (
      <span aria-disabled title={word("tabs.label.chooseAPlaceFirst", { label: row.label })} className={cn(RAIL_ROW, "text-ds-on-dark-muted opacity-ds-disabled cursor-default")}>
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
      aria-label={row.dot ? `${row.label}: ${row.dot}` : row.badge ? `${row.label}: ${row.badge}` : row.soon ? `${row.label}: ${word("tabs.label.soon")}` : row.live ? word("tabs.label.live", { label: row.label, live: row.live }) : row.label}
      aria-current={row.active ? "page" : undefined}
      className={cn(RAIL_ROW, row.active ? "bg-ds-pink-950 text-ds-pink-200 font-semibold" : "text-ds-on-dark-muted hover:bg-muted hover:text-ds-on-dark")}
    >
      {inner}
    </Link>
  );
}
