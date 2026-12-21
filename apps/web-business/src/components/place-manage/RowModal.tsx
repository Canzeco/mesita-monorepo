"use client";

// A click on any Monitor row opens this (MESITA-5379, Pato: "if i click any
// event in any of the pages, just open a modal … do the same for all"). One
// shape for every page: who and when, the big figure, the details as
// label…value lines, then where to go next; the row's links live here, not on
// the row. A centred modal on a computer, a sheet from the bottom on a phone.
// Native <dialog> (like ConfirmDialog): Esc, ✕, a backdrop click and Back
// close it. The open row is ?open=<id> in the URL, pushed on open, so Back
// closes it and the link reopens it.

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { Icon } from "@phosphor-icons/react";
import { XIcon } from "@phosphor-icons/react/dist/ssr";
import type { SplitBar, SplitTone } from "@/lib/monitor";
import { FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { COMMERCE_ACCOUNT, STRIPE_ACCOUNT, type RowAccount } from "@/lib/row-account";
import { cn } from "@/lib/utils";
import { useT } from "@/i18n/useT";

/** Which row is open: ?open=<id>, else the ?id= deep link's row until closed. */
export function useOpenRow(deepLink: string | null = null) {
  const sp = useSearchParams();
  const pushed = useRef(false);
  const [dismissed, setDismissed] = useState(false);
  const fromUrl = sp.get("open");
  const openId = fromUrl ?? (dismissed ? null : deepLink);

  function write(id: string | null, push: boolean) {
    const u = new URL(window.location.href);
    if (id) u.searchParams.set("open", id);
    else u.searchParams.delete("open");
    if (push) window.history.pushState(null, "", u);
    else window.history.replaceState(null, "", u);
  }

  return {
    openId,
    open(id: string) {
      write(id, true);
      pushed.current = true;
    },
    close() {
      setDismissed(true);
      if (!fromUrl) return;
      if (pushed.current) {
        pushed.current = false;
        window.history.back();
      } else write(null, false);
    },
  };
}

/** The hover and focus look of a row that opens a modal: a visible inset
 *  ring on keyboard focus, never a bare outline-none. */
export const OPENS =
  "hover:bg-muted/40 focus-visible:bg-muted/40 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** A link, or with `onClick` a button that acts inside the modal. */
export type ModalAction = { key: string; label: React.ReactNode; icon?: Icon } & ({ href: string } | { onClick: () => void });

const ACTION_CLASS = cn("bg-muted hover:bg-muted/70 inline-flex h-11 items-center gap-2 rounded-xl px-4 text-ds-subhead font-semibold", FOCUS_RING_CLASS);

/** One line: a label on the left, the figure on the right. */
export function Line({
  label,
  value,
  strong,
  muted,
  top,
}: {
  label: string;
  value: React.ReactNode;
  strong?: boolean;
  muted?: boolean;
  /** A hairline above: the total under its parts. */
  top?: boolean;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4 py-2 text-ds-subhead", top && "border-border mt-1 border-t pt-3")}>
      <dt className={cn("text-muted-foreground", strong && "text-foreground font-semibold")}>{label}</dt>
      <dd className={cn("text-right tabular-nums", strong && "font-semibold", muted && "text-muted-foreground")}>{value}</dd>
    </div>
  );
}

/** The Commerce account and the Stripe account the row belongs to
 *  (MESITA-7160), under its details; nothing for a row with neither. */
export function AccountLines({ account }: { account?: RowAccount | null }) {
  const lines = [COMMERCE_ACCOUNT, STRIPE_ACCOUNT].map((c) => [c.label, c.text({ account }, "")]).filter(([, v]) => v !== "—");
  if (!lines.length) return null;
  return (
    <dl className="border-border mt-2 flex flex-col border-t pt-2">
      {lines.map(([label, value]) => (
        <Line key={label} label={label} value={<span className="break-all">{value}</span>} muted />
      ))}
    </dl>
  );
}

/** A split bar's colours (MESITA-5606), all brand tokens (MESITA-5673): the
 *  place's part the status green's deep words (it worked: the place's money),
 *  Mesita's the brand pink, the bonus the Buy Credits green, whose role is
 *  "buying credits ahead and the bonus that comes with them". Colour is
 *  never the only sign: every part is named with its amount under the bar. */
const SPLIT_TONE: Record<SplitTone, string> = {
  place: "bg-status-green-foreground",
  mesita: "bg-primary",
  now: "bg-status-green-foreground",
  bonus: "bg-action-buy-credits",
};

/** One amount drawn as a bar split into its parts, then each part by name.
 *  The only arithmetic is the width: each part grows by its cents. */
export function SplitBarView({ bar }: { bar: SplitBar }) {
  const drawn = bar.parts.filter((p) => p.cents > 0);
  return (
    <section className="py-2">
      <div className="flex items-baseline justify-between gap-4 text-ds-subhead">
        <h3 className="font-semibold">{bar.title}</h3>
        <span className="font-semibold tabular-nums">{bar.total}</span>
      </div>
      <div className="bg-muted mt-2 flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {drawn.map((p) => (
          <span key={p.key} className={cn("min-w-1.5", SPLIT_TONE[p.key])} style={{ flexGrow: p.cents, flexBasis: 0 }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-ds-subhead">
        {bar.parts.map((p) => (
          <li key={p.key} className="flex min-w-0 items-start gap-2">
            <span className={cn("mt-2 size-2.5 shrink-0 rounded-full", SPLIT_TONE[p.key])} aria-hidden />
            <span className="min-w-0">
              <span className="text-muted-foreground">{p.label}</span> <span className="font-semibold tabular-nums">{p.amount}</span>
              {p.note ? <span className="text-muted-foreground block text-ds-caption-1">{p.note}</span> : null}
            </span>
          </li>
        ))}
      </ul>
      {bar.caption ? <p className="text-muted-foreground mt-2 text-ds-caption-1">{bar.caption}</p> : null}
    </section>
  );
}

export function RowModal({
  face,
  title,
  badge,
  sub,
  big,
  strike,
  children,
  actions = [],
  id,
  onClose,
}: {
  face: React.ReactNode;
  title: React.ReactNode;
  badge?: React.ReactNode;
  sub?: React.ReactNode;
  /** The figure the row is about, in display type. */
  big?: string | null;
  /** Nothing was collected: the figure struck through. */
  strike?: boolean;
  /** The details, usually a <dl> of <Line>s. */
  children?: React.ReactNode;
  actions?: ModalAction[];
  /** The row's own id, quiet, bottom right. */
  id?: string | null;
  onClose: () => void;
}) {
  const t = useT();
  const titleId = useId();
  const ref = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => opener?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // The padded box fills the dialog, so a click on the dialog itself is the backdrop.
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "border-border bg-card text-foreground hidden overflow-y-auto border p-0 shadow-elev backdrop:bg-ds-dim open:block",
        "m-auto max-h-[88vh] w-[min(30rem,calc(100vw-2rem))] rounded-2xl",
        // A phone: a sheet from the bottom, full width, clear of the home indicator.
        "max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:pb-[env(safe-area-inset-bottom)]",
      )}
    >
      <div className="flex flex-col">
        <div className="flex items-start gap-3 px-5 pt-5">
          <span className="shrink-0">{face}</span>
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <h2 id={titleId} className="min-w-0 truncate font-semibold">
                {title}
              </h2>
              {badge}
            </div>
            {sub ? <p className="text-muted-foreground mt-0.5 text-ds-subhead">{sub}</p> : null}
          </div>
          <button
            type="button"
            aria-label={t("common.label.close")}
            onClick={onClose}
            className={cn("text-muted-foreground hover:bg-muted hover:text-foreground -mt-2 -mr-2 grid size-11 shrink-0 place-items-center rounded-full", FOCUS_RING_CLASS)}
          >
            <XIcon size={18} weight="bold" aria-hidden />
          </button>
        </div>
        {big ? (
          <p className={cn("font-display px-5 pt-3 text-ds-title-1 font-semibold tabular-nums", strike && "text-muted-foreground line-through")}>{big}</p>
        ) : null}
        {children ? <div className="px-5 pt-2">{children}</div> : null}
        {actions.length || id ? (
          <div className="flex flex-wrap items-center gap-2 px-5 pt-3 pb-5">
            {actions.map((a) => {
              const I = a.icon;
              const inside = (
                <>
                  {I ? <I size={16} weight="bold" aria-hidden /> : null}
                  {a.label}
                </>
              );
              return "href" in a ? (
                <Link key={a.key} href={a.href} className={ACTION_CLASS}>
                  {inside}
                </Link>
              ) : (
                <button key={a.key} type="button" onClick={a.onClick} className={ACTION_CLASS}>
                  {inside}
                </button>
              );
            })}
            {id ? <span className="text-muted-foreground ml-auto font-mono text-ds-caption-1 tabular-nums">{id}</span> : null}
          </div>
        ) : (
          <div className="pb-5" />
        )}
      </div>
    </dialog>
  );
}
