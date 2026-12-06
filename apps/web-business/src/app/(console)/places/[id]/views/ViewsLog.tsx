"use client";

// Who viewed, liked and shared (MESITA-3213; the whole Views page since
// MESITA-4538, a signed-in viewer's name links to Customers, Pato: "the list of logs is super
// important, also mentioning who say what ... based that kinda of the current
// social feed"). Social's row without the place's photo, since the page is one
// place: the guest's face with the Instagram mark, the name, the verb, and under
// it their Instagram and the time. What the server sends is Social's rule: a
// signed-out view or a guest without a verified, shown Instagram has no
// handle; only a signed-out view has no photo (every profile is public,
// MESITA-4690). A click on an event opens its modal (MESITA-5379): the event,
// the guest's totals here (one Customers read) and buttons to their card and
// all their views.
//
// Design pass (MESITA-5779): a row is the Monitor frame's grid, face · name
// and verb over the handle and followers · the time on the right, so at
// 375 px the name truncates and the time never breaks. The Instagram mark is
// an ink disc (no colour literal). Empty is the frame's MonitorEmpty, Older
// is the frame's 44 px row, a failed Older is an alert. The sentences come
// from the console catalog (`views.*`); buttons and column words stay
// English (Spanglish rule).

import { useEffect, useState } from "react";
import { EyeIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { listCustomers, listPlaceViewsLog, type PlaceViewEvent, type PlaceViewsLog } from "@/lib/business-api";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { customerHref, customerListHref, type CustomerRow } from "@/lib/monitor";
import { CUSTOMER_COLUMNS } from "@/lib/monitor-columns";
import { FilterBanner, MonitorCard, MonitorEmpty } from "@/components/place-manage/MonitorList";
import { Line, OPENS, RowModal, useOpenRow } from "@/components/place-manage/RowModal";
import { useLanguage, useT } from "@/i18n/useT";
import type { ConsoleLanguage } from "@/i18n/languages";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

/** face · name and verb over the meta line · the time. */
const ROW = "grid min-h-14 grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-3 px-4 py-2.5 text-sm sm:px-5";
const MARK = "ring-card absolute -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full ring-2";

/** The date's locale: English keeps the US form it always had. */
const DATE_LOCALE: Record<ConsoleLanguage, string> = { en: "en-US", "es-MX": "es-MX", "pt-BR": "pt-BR" };

/** One decimal, no trailing ".0": 1.2, 15, 1.5. */
const oneDecimal = (n: number) => String(Math.round(n * 10) / 10).replace(/\.0$/, "");

/** "1.2K followers", "1.5M followers" (MESITA-6029: a count that rounds to
 *  1000K reads 1M). */
function useFollowersLine() {
  const t = useT();
  return (n: number): string | null => {
    if (n <= 0) return null;
    const text = n < 1000 ? String(n) : n < 999_950 ? `${oneDecimal(n / 1000)}K` : `${oneDecimal(n / 1_000_000)}M`;
    return t("views.followers", { count: n, n: text });
  };
}

function useWhen() {
  const { language } = useLanguage();
  return (iso: string, timezone: string): string =>
    new Date(iso).toLocaleString(DATE_LOCALE[language], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    });
}

function Face({ person }: { person: PlaceViewEvent["person"] }) {
  return (
    <span className="relative block h-8 w-8 shrink-0">
      {person.avatarUrl ? (
        <SizedImg src={person.avatarUrl} size="thumb" alt="" className="h-8 w-8 rounded-full object-cover" />
      ) : (
        <span className="bg-muted block h-8 w-8 overflow-hidden rounded-full" aria-hidden>
          <DefaultAvatar className="h-full w-full" />
        </span>
      )}
      {person.instagram ? (
        <span aria-hidden className={cn(MARK, "bg-foreground text-background -left-1")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" className="h-2.5 w-2.5">
            <rect width="20" height="20" x="2" y="2" rx="5" />
            <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
            <path d="M17.5 6.5h.01" />
          </svg>
        </span>
      ) : null}
    </span>
  );
}

/** An event's id in the URL: what happened, when and who (MESITA-6029: two
 *  guests at the same instant open their own modal). */
const eventId = (e: PlaceViewEvent) => `${e.kind}-${e.at}-${e.customer ?? "guest"}`;

/** Their Instagram and followers, joined by dots; null when neither. */
function Handle({ event, link }: { event: PlaceViewEvent; link?: boolean }) {
  const followersLine = useFollowersLine();
  const { person } = event;
  const followers = followersLine(person.followers);
  if (!person.handle && !followers) return null;
  return (
    <>
      {person.handle ? (
        link ? (
          <a
            href={`https://www.instagram.com/${encodeURIComponent(person.handle)}/`}
            target="_blank"
            rel="noopener noreferrer"
            className={cn("hover:text-foreground rounded-sm underline underline-offset-2", FOCUS_RING_CLASS)}
          >
            @{person.handle}
          </a>
        ) : (
          `@${person.handle}`
        )
      ) : null}
      {person.handle && followers ? " · " : null}
      {followers}
    </>
  );
}

function EventRow({ event, timezone, onOpen }: { event: PlaceViewEvent; timezone: string; onOpen: () => void }) {
  const t = useT();
  const when = useWhen();
  const signedOut = !event.customer;
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(ROW, OPENS, "w-full text-left")}>
        <Face person={event.person} />
        <span className="flex min-w-0 flex-col">
          <span className="flex min-w-0 items-baseline gap-1">
            <span className={cn("truncate font-medium", signedOut && "text-muted-foreground")}>{event.person.name}</span>
            <span className="shrink-0">{t(`views.verb.${event.kind}`)}</span>
          </span>
          {event.person.handle || event.person.followers > 0 ? (
            <span className="text-muted-foreground truncate">
              <Handle event={event} />
            </span>
          ) : null}
        </span>
        <time dateTime={event.at} className="text-muted-foreground self-start pt-0.5 text-xs whitespace-nowrap tabular-nums">
          {when(event.at, timezone)}
        </time>
      </button>
    </li>
  );
}

/** One event's modal: what happened, then the guest's totals here. */
function EventModal({ placeId, event, timezone, onClose }: { placeId: string; event: PlaceViewEvent; timezone: string; onClose: () => void }) {
  const t = useT();
  const when = useWhen();
  const { language } = useLanguage();
  const { customer } = event;
  const [guest, setGuest] = useState<CustomerRow | null | "error" | "loading">(customer ? "loading" : null);
  useEffect(() => {
    if (!customer) return;
    let live = true;
    void attempt(listCustomers(placeId, customer)).then((r) => {
      if (live) setGuest(r.ok ? (r.data.rows[0] ?? null) : "error");
    });
    return () => {
      live = false;
    };
  }, [placeId, customer]);
  return (
    <RowModal
      face={<Face person={event.person} />}
      title={t(`views.title.${event.kind}`, { name: event.person.name })}
      sub={
        <>
          <Handle event={event} link />
          {event.person.handle || event.person.followers > 0 ? " · " : null}
          <span className="whitespace-nowrap">{when(event.at, timezone)}</span>
        </>
      }
      actions={
        customer
          ? [
              { key: "customer", href: customerHref(placeId, customer), label: "Customer card", icon: UserCircleIcon },
              { key: "views", href: customerListHref(placeId, "views", customer), label: "All their views", icon: EyeIcon },
            ]
          : []
      }
      onClose={onClose}
    >
      {!customer ? (
        <p className="text-muted-foreground py-1.5 text-sm">{t("views.signedOut")}</p>
      ) : guest === "loading" ? (
        <div className="flex flex-col gap-2 py-1.5" aria-busy="true" aria-label={t("views.totalsLoading")}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="bg-muted h-5 animate-pulse rounded" />
          ))}
        </div>
      ) : guest === "error" ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "my-1.5 text-sm")}>
          {t("views.totalsError")}
        </p>
      ) : guest ? (
        <dl className="flex flex-col">
          {CUSTOMER_COLUMNS.map((col) => (
            <Line key={col.label} label={col.label === "Credit" ? "Credit (you owe)" : col.label} value={col.text(guest, timezone, language)} />
          ))}
        </dl>
      ) : null}
    </RowModal>
  );
}

/** The summary did not load while the list did: one quiet line, so the
 *  missing card is not a silent gap. */
export function ViewsSummaryMissing() {
  const t = useT();
  return (
    <p role="status" className="text-muted-foreground border-border rounded-2xl border border-dashed px-4 py-3 text-sm sm:px-5">
      {t("views.summaryError")}
    </p>
  );
}

export function ViewsLog({
  placeId,
  timezone,
  initial,
  customer = null,
}: {
  placeId: string;
  timezone: string;
  initial: PlaceViewsLog;
  customer?: string | null;
}) {
  const t = useT();
  const [events, setEvents] = useState(initial.events);
  const [next, setNext] = useState(initial.next);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modal = useOpenRow();
  const open = modal.openId ? events.find((e) => eventId(e) === modal.openId) : undefined;

  async function more() {
    if (!next) return;
    setBusy(true);
    setError(null);
    const r = await attempt(listPlaceViewsLog(placeId, next, customer));
    setBusy(false);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setEvents((all) => [...all, ...r.data.events]);
    setNext(r.data.next);
  }

  return (
    <MonitorCard>
      {customer ? (
        <FilterBanner
          text={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
          clearHref={`/places/${encodeURIComponent(placeId)}/views`}
        />
      ) : null}
      {events.length === 0 ? (
        <MonitorEmpty text={customer ? t("views.emptyFiltered") : t("views.empty")} />
      ) : (
        <ul className="divide-border divide-y">
          {events.map((event, i) => (
            <EventRow key={`${i}|${event.kind}|${event.at}`} event={event} timezone={timezone} onOpen={() => modal.open(eventId(event))} />
          ))}
        </ul>
      )}
      {error ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "mx-4 my-3 sm:mx-5")}>
          {error}
        </p>
      ) : null}
      {next ? (
        <button
          type="button"
          disabled={busy}
          aria-busy={busy}
          onClick={() => void more()}
          className={cn(
            "text-muted-foreground hover:text-foreground hover:bg-muted/40 border-border min-h-11 border-t px-4 py-3 text-left text-sm font-semibold disabled:opacity-60 sm:px-5",
            FOCUS_RING_CLASS,
          )}
        >
          {busy ? "Loading…" : "Older"}
        </button>
      ) : null}
      {open ? <EventModal placeId={placeId} event={open} timezone={timezone} onClose={modal.close} /> : null}
    </MonitorCard>
  );
}
