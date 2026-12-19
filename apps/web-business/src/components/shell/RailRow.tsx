import Link from "next/link";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { StatusBox } from "@/components/place-manage/VoucherBadge";
import { cn } from "@/lib/utils";
import type { AccountFace, Row } from "./shell-menu";
import { word } from "@/i18n/word";

/** Every menu row is one size (Pato, MESITA-3153: "standardized on
 *  sizes"): 44px tall (MESITA-6781), the same inset as the place card, a
 *  20px icon slot. 36px from lg, where a mouse points (MESITA-7453). */
const ROW = "flex h-11 lg:h-9 items-center gap-2.5 rounded-xl px-3.5 text-[0.9375rem] transition-colors";

export function RailRow({ row }: { row: Row }) {
  const RowIcon = row.icon;
  const inner = (
    <>
      <span className="flex w-6 shrink-0 justify-center">
        {row.face ? (
          <FaceDot face={row.face} />
        ) : (
          // Solid on the open page (Pato, MESITA-3235).
          <RowIcon size={20} weight={row.active ? "fill" : "regular"} aria-hidden />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate">{row.label}</span>
      {row.live ? (
        <span className="bg-wine inline-grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-xs font-bold text-white tabular-nums" aria-hidden>
          {row.live}
        </span>
      ) : null}
      {row.badge ? <StatusBox label={row.badge} color="blue" /> : null}
      {row.locked ? <LockSimpleIcon size={16} weight="bold" className="text-muted-foreground shrink-0" aria-hidden /> : null}
      {row.dot ? <span className="bg-muted-foreground size-1.5 shrink-0 rounded-full" aria-hidden /> : null}
    </>
  );
  if (!row.href) {
    return (
      <span
        aria-disabled
        title={word("tabs.label.chooseAPlaceFirst", { label: row.label })}
        className={cn(ROW, "text-foreground cursor-default opacity-40")}
      >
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
      className={cn(
        ROW,
        row.active ? "bg-muted text-foreground font-semibold" : "text-foreground hover:bg-muted/60",
      )}
    >
      {inner}
    </Link>
  );
}

/** The account's face, 24px round (MESITA-6846): Google's photo, else the
 *  initials. Google's photo host refuses some referrers, so none is sent. */
function FaceDot({ face }: { face: AccountFace }) {
  if (face.photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={face.photo} alt="" referrerPolicy="no-referrer" className="size-6 rounded-full object-cover" />;
  }
  return (
    <span className="bg-(--rail-pill) text-foreground grid size-6 place-items-center rounded-full text-[0.625rem] font-bold" aria-hidden>
      {face.initials}
    </span>
  );
}
