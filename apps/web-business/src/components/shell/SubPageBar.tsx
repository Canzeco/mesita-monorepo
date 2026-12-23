"use client";

// A page's sub-pages, inside its dark header (MESITA-7676, Pato 2026-12-22:
// "the sub-pages belong inside the header", one menu on every page). One bar:
// a track of white at 12% on the ink band, each sub-page a link at least 44px
// tall and as wide as the others, the open one a white chip with ink words.
// Every sub-page keeps its address, so each is a link and the open one is
// `aria-current`. When they do not fit, the bar scrolls sideways with the
// open one in view: never two rows, never smaller words, never a select.

import Link from "next/link";
import { useEffect, useRef } from "react";
import { LockSimpleIcon } from "@phosphor-icons/react/dist/ssr";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

export type SubPage = {
  key: string;
  label: string;
  /** Its own address. One that starts with `#` is a box of this page. */
  href: string;
  /** A padlock after the word, with this spoken name. */
  locked?: string;
  /** An empty slot after the word a page may portal a count into. */
  slotId?: string;
  /** One sentence on what this sub-page is: the header's line while it is open (MESITA-7690). */
  line?: string;
};

/** The widest a sub-page grows: past it the bar stops short of the header's
 *  right edge instead of stretching two words across the page. */
const ITEM_MAX_REM = 11;
/** From this many the bar always runs the header's full width, so its right
 *  edge meets the buttons above it (MESITA-7763). */
const FULL_FROM = 5;

export function SubPageBar({ label, items, current }: { label: string; items: readonly SubPage[]; current: string }) {
  // The open one may sit past the edge on a phone: bring it into the row.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = nav.current;
    const on = row?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!row || !on) return;
    const left = on.offsetLeft - row.offsetLeft;
    // Centered, so it clears the fade either edge may wear.
    if (left + on.offsetWidth > row.scrollLeft + row.clientWidth || left < row.scrollLeft) row.scrollLeft = left - (row.clientWidth - on.offsetWidth) / 2;
  }, [current]);
  // More sub-pages than fit: the edge they hide behind fades, so the row
  // reads as one that scrolls. Written on the element, never in state.
  useEffect(() => {
    const row = nav.current;
    if (!row) return;
    const fade = () => {
      const more = row.scrollWidth - row.clientWidth - row.scrollLeft > 1;
      const before = row.scrollLeft > 1;
      const mask = more || before ? `linear-gradient(to right, ${before ? "transparent, #000 2.5rem" : "#000"}, ${more ? "#000 calc(100% - 2.5rem), transparent" : "#000"})` : "";
      row.style.maskImage = mask;
      row.style.webkitMaskImage = mask;
    };
    fade();
    row.addEventListener("scroll", fade, { passive: true });
    const sized = new ResizeObserver(fade);
    sized.observe(row);
    return () => {
      row.removeEventListener("scroll", fade);
      sized.disconnect();
    };
  }, [items.length, current]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      data-sub-pages=""
      style={items.length < FULL_FROM ? { maxWidth: `${items.length * ITEM_MAX_REM}rem` } : undefined}
      className="scrollbar-none grid w-full auto-cols-[minmax(max-content,1fr)] grid-flow-col gap-ds-xs overflow-x-auto rounded-ds-lg bg-white/12 p-ds-xs"
    >
      {items.map((p) => {
        const on = p.key === current;
        const cls = cn(
          "inline-flex h-11 items-center justify-center gap-ds-sm rounded-ds-md px-ds-lg text-ds-subhead font-semibold whitespace-nowrap transition-colors",
          on ? "bg-ds-paper text-ds-ink shadow-ds-segment" : "text-ds-on-dark hover:bg-white/10",
          FOCUS_RING_CLASS,
          "focus-visible:ring-inset focus-visible:ring-offset-0",
          on && "focus-visible:ring-ds-ink",
        );
        const body = (
          <>
            {p.label}
            {p.locked ? <LockSimpleIcon size={14} weight="bold" aria-label={p.locked} /> : null}
            {p.slotId ? <span id={p.slotId} className="empty:hidden" /> : null}
          </>
        );
        // A box of this page: a plain link, so the address's hash changes and
        // the page hears it (a router push fires no `hashchange`).
        return p.href.startsWith("#") ? (
          <a key={p.key} href={p.href} aria-current={on ? "page" : undefined} className={cls}>
            {body}
          </a>
        ) : (
          <Link key={p.key} href={p.href} aria-current={on ? "page" : undefined} className={cls}>
            {body}
          </Link>
        );
      })}
    </nav>
  );
}
