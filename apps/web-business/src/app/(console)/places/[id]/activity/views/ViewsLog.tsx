"use client";

// Views: who viewed and shared. Likes: who liked, its own page since
// MESITA-7262 (Pato: "divide views and likes"), the same table without the
// Action column, since every row says the same. (MESITA-3213; the whole Views page since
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
// Since MESITA-6549 the log is the Monitor pattern's one table: Guest (face,
// name, #code) · Instagram · When · Action, the action the status box at the
// right; title on top, "Showing N" and Older at the bottom. The log has no
// server count, so its total shows once nothing older is left. The Instagram mark is
// an ink disc (no colour literal). Empty is the frame's MonitorEmpty, Older
// is the frame's 44 px row, a failed Older is an alert. The sentences come
// from the console catalog (`views.*`); buttons and column words stay
// English (Spanglish rule).

import type { MonitorPeriod } from "@/lib/monitor-period";
import { useEffect, useState } from "react";
import { EyeIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { listCustomers } from "@/lib/api/monitor";
import { listPlaceViewsLog, type PlaceViewEvent, type PlaceViewsLog, type ViewsList } from "@/lib/api/views";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { customerHref, customerListHref, when, type CustomerRow } from "@/lib/monitor";
import { CUSTOMER_COLUMNS } from "@/lib/monitor-columns";
import { FilterBanner, GuestName, knownTotal, MonitorCard, MonitorEmpty, TableFoot, TableHead } from "@/components/place-manage/MonitorList";
import { MonitorTable } from "@/components/place-manage/MonitorTable";
import type { Column } from "@/lib/monitor-columns";
import type { StatusColor } from "@mesita/place-profile/lib/ticket-catalog";
import { Line, RowModal, useOpenRow } from "@/components/place-manage/RowModal";
import { useLanguage, useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";
import { placeTabHref } from "@/lib/routes";

const MARK = "ring-card absolute -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full ring-2";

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

/** Monitor's one clock ("21 Nov, 14:32", MESITA-6038), in the console's
 *  language. */
function useWhen() {
  const { language } = useLanguage();
  return (iso: string, timezone: string): string => when(iso, timezone, language);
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

/** The table's Instagram cell: the handle and followers, or a dash. */
function instagramText(e: PlaceViewEvent): string {
  const parts = [e.person.handle ? `@${e.person.handle}` : null, e.person.followers > 0 ? followersShort(e.person.followers) : null].filter(Boolean);
  return parts.length ? parts.join(" · ") : "—";
}

/** "1.2K", "15", "1.5M": the follower count without its word, for a cell. */
function followersShort(n: number): string {
  return n < 1000 ? String(n) : n < 999_950 ? `${oneDecimal(n / 1000)}K` : `${oneDecimal(n / 1_000_000)}M`;
}

/** What happened, as the row's status box at the right (MESITA-6549): a view
 *  grey, a like red, a share blue. The words stay English (column words). */
const ACTION: Record<PlaceViewEvent["kind"], { label: string; color: StatusColor }> = {
  viewed: { label: "Viewed", color: "grey" },
  saved: { label: "Liked", color: "red" },
  shared: { label: "Shared", color: "blue" },
};

/** Views' columns, after the guest: Instagram · When · Action (the status box). */
const VIEW_COLUMNS: Column<PlaceViewEvent>[] = [
  { label: "Instagram", text: (e) => instagramText(e) },
  // On a phone row the time joins the grey line under the name, as on every
  // Monitor page (MESITA-6550), not a label-and-value line.
  { label: "When", phone: "sub", text: (e, tz, lng) => when(e.at, tz, lng) },
  { label: "Action", text: (e) => ACTION[e.kind].label, tone: (e) => ACTION[e.kind].color },
];

/** Likes' columns: no Action, every row is a like. */
const LIKE_COLUMNS = VIEW_COLUMNS.filter((c) => c.label !== "Action");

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
  list,
  timezone,
  initial,
  customer = null,
  period = null,
}: {
  placeId: string;
  list: ViewsList;
  timezone: string;
  initial: PlaceViewsLog;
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
      <TableHead title={list === "likes" ? "Likes" : "Views"} total={knownTotal(null, events.length, Boolean(next))} />
      {customer ? (
        <FilterBanner
          text={t("views.filtered", { name: events[0]?.person.name ?? t("views.thisGuest") })}
          clearHref={placeTabHref(placeId, "views")}
        />
      ) : null}
      {events.length === 0 ? (
        <MonitorEmpty text={customer ? t("views.emptyFiltered") : t(list === "likes" ? "views.emptyLikes" : "views.empty")} />
      ) : (
        <MonitorTable
          rows={events}
          rowKey={(e) => `${eventId(e)}|${events.indexOf(e)}`}
          guestLabel="Guest"
          guest={(e, sub) => <GuestName face={null} name={e.person.name} customer={e.customer} avatar={<Face person={e.person} />} sub={sub} />}
          indent={42}
          columns={list === "likes" ? LIKE_COLUMNS : VIEW_COLUMNS}
          timezone={timezone}
          onOpen={(e) => modal.open(eventId(e))}
        />
      )}
      <TableFoot shown={events.length} total={knownTotal(null, events.length, Boolean(next))} more={Boolean(next)} busy={busy} error={error} onOlder={() => void more()} />
      {open ? <EventModal placeId={placeId} event={open} timezone={timezone} onClose={modal.close} /> : null}
    </MonitorCard>
  );
}
