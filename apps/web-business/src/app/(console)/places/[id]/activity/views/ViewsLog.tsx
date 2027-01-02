"use client";

// Views: who viewed. Likes: who liked, its own page since MESITA-7262 (Pato:
// "divide views and likes"). Each lists one thing, so neither has an Action
// column (MESITA-7272). (MESITA-3213; the whole Views page since
// MESITA-4538, a signed-in viewer's name links to Customers, Pato: "the list of logs is super
// important, also mentioning who say what ... based that kinda of the current
// social feed"). Social's row without the place's photo, since the page is one
// place: the guest's face, the name, the verb, and under it the time. Only a
// signed-out view has no photo (MESITA-4690). A click on an event opens its modal (MESITA-5379): the event,
// the guest's totals here (one Customers read) and buttons to their card and
// all their views.
//
// Since MESITA-6549 the log is the Monitor pattern's one table: Guest (face,
// name, #code) · When; title on top, "Showing N" and Older at the bottom. The log has no
// server count, so its total shows once nothing older is left; Likes passes its own. Empty is the frame's MonitorEmpty, Older
// is the frame's 44 px row, a failed Older is an alert. The sentences come
// from the console catalog (`views.*`); buttons and column words stay
// English (Spanglish rule).
//
// A member who is not Public (MESITA-8185) is "A private user" and the day: no
// name, photo, customer or hour comes from the server.

import type { MonitorPeriod } from "@/lib/monitor-period";
import Link from "next/link";
import { useEffect, useState } from "react";
import { CARD_TITLE_CLASS } from "@/components/shell/Page";
import { EyeIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { listCustomers } from "@/lib/api/monitor";
import { listPlaceViewsLog, type PlaceViewEvent, type PlaceViewsLog, type ViewsList } from "@/lib/api/views";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { customerHref, customerListHref, eventWhen, type CustomerRow } from "@/lib/monitor";
import { CUSTOMER_COLUMNS } from "@/lib/monitor-columns";
import {
  FilterBanner,
  knownTotal,
  MonitorCard,
  MonitorEmpty,
  TableFoot,
  TableHead,
} from "@/components/place-manage/MonitorFrame";
import { GuestName } from "@/components/place-manage/GuestCell";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import type { Column } from "@/lib/monitor-columns";
import { Line, RowModal, useOpenRow } from "@/components/place-manage/RowModal";
import { useLanguage, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { word } from "@/i18n/word";

/** Monitor's one clock ("21 Nov, 14:32", MESITA-6038), in the console's
 *  language. */
function useWhen() {
  const { language } = useLanguage();
  return (e: PlaceViewEvent, timezone: string): string => eventWhen(e, timezone, language);
}

function Face({ person }: { person: PlaceViewEvent["person"] }) {
  return (
    <span className="block h-8 w-8 shrink-0">
      {person.avatarUrl ? (
        <SizedImg src={person.avatarUrl} size="thumb" alt="" className="h-8 w-8 rounded-full object-cover" />
      ) : (
        <span className="bg-muted block h-8 w-8 overflow-hidden rounded-full" aria-hidden>
          <DefaultAvatar className="h-full w-full" />
        </span>
      )}
    </span>
  );
}

/** An event's id in the URL: what happened, when and who (MESITA-6029: two
 *  guests at the same instant open their own modal). */
const eventId = (e: PlaceViewEvent) => `${e.kind}-${e.at}-${e.customer ?? "guest"}`;

/** The columns of both lists, after the guest: When. */
const VIEW_COLUMNS: Column<PlaceViewEvent>[] = [
  // On a phone row the time joins the grey line under the name, as on every
  // Monitor page (MESITA-6550), not a label-and-value line.
  { get label() { return word("monitor.label.when"); }, phone: "sub", text: (e, tz, lng) => eventWhen(e, tz, lng) },
];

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
      title={t(`views.title.${event.kind}`, { name: event.private ? t("views.privateUser") : event.person.name })}
      sub={<span className="whitespace-nowrap">{when(event, timezone)}</span>}
      actions={
        customer
          ? [
              { key: "customer", href: customerHref(placeId, customer), label: t("monitor.label.customerCard"), icon: UserCircleIcon },
              { key: "views", href: customerListHref(placeId, "views", customer), label: t("monitor.label.allTheirClicks"), icon: EyeIcon },
            ]
          : []
      }
      onClose={onClose}
    >
      {!customer ? (
        <p className="text-muted-foreground py-2 text-ds-subhead">{t(event.private ? "views.privateNote" : "views.signedOut")}</p>
      ) : guest === "loading" ? (
        <div className="flex flex-col gap-2 py-2" aria-busy="true" aria-label={t("views.totalsLoading")}>
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="bg-muted h-5 animate-pulse rounded-ds-xs" />
          ))}
        </div>
      ) : guest === "error" ? (
        <p role="alert" className={cn(ERROR_BOX_CLASS, "my-2 text-ds-subhead")}>
          {t("views.totalsError")}
        </p>
      ) : guest ? (
        <dl className="flex flex-col">
          {CUSTOMER_COLUMNS.map((col) => (
            <Line key={col.label} label={col.id === "credit" ? t("monitor.label.creditYouOwe") : col.label} value={col.text(guest, timezone, language)} />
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
    <p role="status" className="text-muted-foreground border-border rounded-2xl border border-dashed px-4 py-3 text-ds-subhead sm:px-5">
      {t("views.summaryError")}
    </p>
  );
}

export function ViewsLog({
  placeId,
  list,
  timezone,
  initial,
  total = null,
  counted = 0,
  customer = null,
  period = null,
  hrefs,
}: {
  placeId: string;
  list: ViewsList;
  /** Where each list lives: the head's two words pick it (MESITA-7650). */
  hrefs: Record<ViewsList, string>;
  timezone: string;
  initial: PlaceViewsLog;
  /** How many there are in the period, when the page knows (Likes). */
  total?: number | null;
  /** What the page's number says, to know that an empty list is not "none". */
  counted?: number;
  customer?: string | null;
  /** MESITA-6754: later pages follow the page's period. */
  period?: MonitorPeriod | null;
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
    const r = await attempt(listPlaceViewsLog(placeId, list, next, customer, period));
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
        <TableHead title={t("common.label.clicks")} total={knownTotal(total, events.length, Boolean(next))} />
      ) : (
        // The card's title is its picker (MESITA-7650): Opens · Likes, the
        // open one in ink with its count, the other grey and a link.
        <div className="flex items-center gap-ds-xl px-4 pt-3 pb-1 sm:px-6 sm:pb-2">
          {(["views", "likes"] as const).map((k) => {
            const label = k === "likes" ? t("monitor.label.likes") : t("common.label.clicks");
            const shown = knownTotal(total, events.length, Boolean(next));
            return k === list ? (
              <h2 key={k} className={cn(CARD_TITLE_CLASS, "flex min-h-11 items-baseline gap-2 pt-2")}>
                {label}
                {shown !== null ? <span className="text-muted-foreground text-ds-subhead font-normal tabular-nums">{shown.toLocaleString("en-US")}</span> : null}
              </h2>
            ) : (
              <Link key={k} href={hrefs[k]} scroll={false} className={cn(CARD_TITLE_CLASS, "text-ds-faint hover:text-ds-ink flex min-h-11 items-baseline rounded-ds-xs pt-2 transition-colors", FOCUS_RING_CLASS)}>
                {label}
              </Link>
            );
          })}
        </div>
      )}
      {customer ? (
        <FilterBanner
          text={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
          clearHref={hrefs.views}
        />
      ) : null}
      {events.length === 0 ? (
        <MonitorEmpty text={customer ? t("views.emptyFiltered") : counted > 0 ? t("views.emptyPrivate") : t(list === "likes" ? "views.emptyLikes" : "views.empty")} />
      ) : (
        <MonitorTable
          rows={events}
          rowKey={(e) => `${eventId(e)}|${events.indexOf(e)}`}
          guestLabel="Guest"
          guest={(e, sub) => <GuestName face={null} name={e.private ? t("views.privateUser") : e.person.name} customer={e.customer} avatar={<Face person={e.person} />} sub={sub} />}
          indent={42}
          columns={VIEW_COLUMNS}
          timezone={timezone}
          onOpen={(e) => modal.open(eventId(e))}
        />
      )}
      <TableFoot shown={events.length} total={knownTotal(total, events.length, Boolean(next))} more={Boolean(next)} busy={busy} error={error} onOlder={() => void more()} />
      {open ? <EventModal placeId={placeId} event={open} timezone={timezone} onClose={modal.close} /> : null}
    </MonitorCard>
  );
}
