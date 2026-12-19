import Link from "next/link";
import { CaretUpDownIcon, StorefrontIcon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "@/lib/utils";
import type { Switcher } from "./shell-menu";
import { word } from "@/i18n/word";

/** The one switcher (MESITA-7453: the place, its organization under it). The place card (MESITA-6555; one card that switches, MESITA-6852): one step lighter than the menu, the current place by a
 *  40px photo, its name and your role, and an up-down caret; the whole card
 *  opens /places. */
export function PlaceCard({ s }: { s: Switcher }) {
  return (
    <Link
      href={s.href}
      title={s.hasPlace ? word("profile.label.switchPlace", { name: s.name }) : word("common.label.places")}
      aria-label={s.hasPlace ? word("profile.label.switchPlace2", { name: s.name }) : word("common.label.places")}
      aria-current={s.active ? "page" : undefined}
      className={cn(
        "flex items-center gap-3 rounded-xl px-3 py-2 transition-colors",
        s.active ? "bg-foreground/30" : "bg-(--rail-card) hover:bg-(--rail-pill)",
      )}
    >
      {s.photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={s.photo} alt="" className="size-8 shrink-0 rounded-full object-cover" />
      ) : (
        <span className="bg-muted text-foreground flex size-8 shrink-0 items-center justify-center rounded-full">
          <StorefrontIcon size={16} aria-hidden />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-foreground truncate text-[0.9375rem] leading-tight font-semibold">{s.name}</span>
        <span className="text-muted-foreground truncate text-xs">{s.organization ?? s.role ?? word("common.label.places")}</span>
      </span>
      <CaretUpDownIcon size={18} className="text-muted-foreground shrink-0" aria-hidden />
    </Link>
  );
}
