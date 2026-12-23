"use client";

// What every Activity list draws around its rows: the card, the title and count
// on top, "Showing N of M" with Older below, the filter line, empty and failed.

import Link from "next/link";
import { Card, CARD_TITLE_CLASS, LoadFailed, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { CURRENCY_MISSING } from "@/lib/monitor";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";
import { TrayIcon, XIcon } from "@phosphor-icons/react/dist/ssr";
import { useT } from "@/i18n/useT";
import type { TFunction } from "i18next";

/** The whole count a table can say (MESITA-6549): what is loaded once nothing
 *  older is left, else the server's own count when it says one that is not
 *  below what is loaded; null when neither is known. */
export function knownTotal(server: number | null | undefined, shown: number, more: boolean): number | null {
  if (!more) return shown;
  return server != null && server >= shown ? server : null;
}

/** The table card's top (MESITA-6549): its title and how many rows there are. */
export function TableHead({ title, total }: { title: string; total: number | null }) {
  return (
    <div className="flex items-baseline gap-2 px-4 pt-5 pb-3 sm:px-6 sm:pt-5 sm:pb-4">
      <h2 className={CARD_TITLE_CLASS}>{title}</h2>
      {total !== null ? <span className="text-muted-foreground text-ds-subhead tabular-nums">{total.toLocaleString("en-US")}</span> : null}
    </div>
  );
}

/** The table card's bottom (MESITA-6549): "Showing N of M" on the left and
 *  Older on the right while older rows are left; a failed Older's error sits
 *  above it. */
export function TableFoot({
  shown,
  total,
  more,
  busy,
  error,
  onOlder,
}: {
  shown: number;
  total: number | null;
  more: boolean;
  busy: boolean;
  error?: string | null;
  onOlder: () => void;
}) {
  const t = useT();
  if (shown === 0 && !error) return null;
  return (
    <>
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-5 my-3 sm:mx-6")}>
          {error}
        </p>
      ) : null}
      <div className="border-hairline flex min-h-11 items-center justify-between gap-3 border-t px-4 py-3 sm:px-6 sm:py-4">
        <p className="text-muted-foreground text-ds-footnote tabular-nums">
          {total !== null
            ? t("monitor.shown", { n: shown.toLocaleString("en-US"), m: total.toLocaleString("en-US") })
            : t("monitor.shownSome", { n: shown.toLocaleString("en-US") })}
        </p>
        {more ? (
          <button
            type="button"
            className={cn(QUIET_PILL_CLASS, "disabled:opacity-60")}
            disabled={busy}
            aria-busy={busy}
            onClick={onOlder}
          >
            {busy ? t("monitor.label.loading2") : t("monitor.label.older")}
          </button>
        ) : null}
      </div>
    </>
  );
}

/** "Showing Ana's visits" with a Show all button (MESITA-4683, Pato: "the
 *  show all button must be bigger and clearer, more visible"; an underlined
 *  word before). */
export function FilterBanner({ text, clearHref }: { text: string; clearHref: string }) {
  const t = useT();
  return (
    <div className="border-hairline bg-thead flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 sm:px-6">
      <p className="text-ds-subhead font-medium">{text}</p>
      <Link
        href={clearHref}
        className={cn(
          "bg-action-business text-action-business-foreground inline-flex h-11 items-center gap-2 rounded-full px-5 text-ds-subhead font-semibold hover:opacity-90",
          FOCUS_RING_CLASS,
        )}
      >
        <XIcon size={16} weight="bold" aria-hidden />
        {t("monitor.label.showAll")}
      </Link>
    </div>
  );
}

/** A failed list read in the owner's language: the missing-currency answer
 *  is the console's own sentence (MESITA-5832); anything else is the
 *  server's. */
export function monitorErrorText(t: TFunction, r: { error: string; code?: string | null }): string {
  return r.code === CURRENCY_MISSING ? t("monitor.currencyMissing") : r.error;
}

/** The card every Monitor page wears around its list. */
export function MonitorCard({ children }: { children: React.ReactNode }) {
  return <Card className="flex min-w-0 flex-col overflow-hidden p-0 sm:p-0">{children}</Card>;
}

/** A list with no rows (MESITA-5673): one quiet glyph and one line, centred
 *  in the card, the same on every Monitor page. */
export function MonitorEmpty({ text, link }: { text: string; /** Where the list starts, when the owner can start it. */ link?: { href: string; label: string } }) {
  return (
    <div className="border-hairline flex flex-col items-center gap-3 border-t px-6 py-8 text-center">
      <span className="bg-muted text-muted-foreground grid size-11 place-items-center rounded-full">
        <TrayIcon size={20} aria-hidden />
      </span>
      <p className="text-muted-foreground max-w-sm text-ds-subhead">{text}</p>
      {link ? (
        <Link href={link.href} className={QUIET_PILL_CLASS}>
          {link.label}
        </Link>
      ) : null}
    </div>
  );
}

/** The server refused or failed: the owner-only card, or what went wrong. A
 *  refusal is not an error, so it stays quiet (MESITA-5673); a failure is the
 *  shell's LoadFailed with Try again, as on every other page (MESITA-5943). */
export function MonitorError({ code, error, retryHref }: { code?: string | null; error: string; retryHref: string }) {
  const t = useT();
  const owner = code === "owner_only" || code === "forbidden";
  // MESITA-6944: a viewer sees views and visits; the rest says so quietly.
  const viewer = code === "viewer_only";
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {owner || viewer ? (
        <Card>
          <p className="font-semibold">{t(viewer ? "monitor.viewerOnlyTitle" : "monitor.ownerOnlyTitle")}</p>
          <p className="text-muted-foreground mt-1 text-ds-subhead">{t(viewer ? "monitor.viewerOnlyBody" : "monitor.ownerOnlyBody")}</p>
        </Card>
      ) : (
        <LoadFailed title={t("monitor.failedTitle")} message={monitorErrorText(t, { error, code })} retryHref={retryHref} />
      )}
    </div>
  );
}
