"use client";

// Who viewed, liked and shared (MESITA-3213; the whole Views page since
// MESITA-4538, a signed-in viewer's name links to Customers, Pato: "the list of logs is super
// important, also mentioning who say what ... based that kinda of the current
// social feed"). Social's row without the place's photo, since the page is one
// place: the guest's face with the Instagram mark (no VIP crown since
// MESITA-4709), the name, the verb, and under
// it their Instagram and the time. What the server sends is Social's rule: a
// signed-out view or a guest without a verified, shown Instagram has no
// handle; only a signed-out view has no photo (every profile is public,
// MESITA-4690). A click on an event opens its modal (MESITA-5379): the event,
// the guest's totals here (one Customers read) and buttons to their card and
// all their views.

import { useEffect, useState } from "react";
import { EyeIcon, UserCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { DefaultAvatar, SizedImg } from "@mesita/place-profile";
import { Card } from "@/components/shell/Page";
import { listCustomers, listPlaceViewsLog, type PlaceViewEvent, type PlaceViewsLog } from "@/lib/business-api";
import { ERROR_BOX_CLASS } from "@/lib/ui-classes";
import { customerHref, customerListHref, type CustomerRow } from "@/lib/monitor";
import { CUSTOMER_COLUMNS } from "@/lib/monitor-columns";
import { FilterBanner } from "@/components/place-manage/MonitorList";
import { Line, OPENS, RowModal, useOpenRow } from "@/components/place-manage/RowModal";
import { cn } from "@/lib/utils";
import { attempt } from "@/lib/attempt";

const VERB: Record<PlaceViewEvent["kind"], string> = {
  viewed: "viewed",
  saved: "liked",
  shared: "shared",
};

const ROW = "flex items-center gap-3 px-4 py-2.5 text-sm sm:px-5";
const MARK = "ring-card absolute -bottom-0.5 flex h-4 w-4 items-center justify-center rounded-full ring-2";

/** "1.2K followers". */
function followersLine(n: number): string | null {
  if (n <= 0) return null;
  const text = n < 1000 ? String(n) : `${String(Math.round(n / 100) / 10).replace(/\.0$/, "")}K`;
  return `${text} ${n === 1 ? "follower" : "followers"}`;
}

function when(iso: string, timezone: string): string {
  return new Date(iso).toLocaleString("en-US", {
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
        <span className="block h-8 w-8 overflow-hidden rounded-full">
          <DefaultAvatar className="h-full w-full" />
        </span>
      )}
      {person.instagram ? (
        <span
          aria-hidden
          className={cn(MARK, "-left-1 bg-[linear-gradient(135deg,oklch(0.70_0.20_30),oklch(0.65_0.20_350))] text-white")}
        >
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

/** An event's id in the URL: what happened and when. */
const eventId = (e: PlaceViewEvent) => `${e.kind}-${e.at}`;

/** Under the name: their Instagram, followers and when. */
function EventMeta({ event, timezone, linkHandle }: { event: PlaceViewEvent; timezone: string; linkHandle?: boolean }) {
  const { person } = event;
  const followers = followersLine(person.followers);
  return (
    <>
      {person.handle ? (
        <>
          {linkHandle ? (
            <a
              href={`https://www.instagram.com/${encodeURIComponent(person.handle)}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground underline underline-offset-2"
            >
              @{person.handle}
            </a>
          ) : (
            `@${person.handle}`
          )}
          {" · "}
        </>
      ) : null}
      {followers ? `${followers} · ` : null}
      <span className="whitespace-nowrap">{when(event.at, timezone)}</span>
    </>
  );
}

function EventRow({ event, timezone, onOpen }: { event: PlaceViewEvent; timezone: string; onOpen: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOpen} className={cn(ROW, OPENS, "w-full text-left")}>
        <Face person={event.person} />
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span>
            <span className="font-medium">{event.person.name}</span> {VERB[event.kind]}
          </span>
          <span className="text-muted-foreground">
            <EventMeta event={event} timezone={timezone} />
          </span>
        </span>
      </button>
    </li>
  );
}

/** One event's modal: what happened, then the guest's totals here. */
function EventModal({ placeId, event, timezone, onClose }: { placeId: string; event: PlaceViewEvent; timezone: string; onClose: () => void }) {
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
      title={`${event.person.name} ${VERB[event.kind]} your place`}
      sub={<EventMeta event={event} timezone={timezone} linkHandle />}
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
        <p className="text-muted-foreground py-1.5 text-sm">A guest who wasn&apos;t signed in. Nothing more is known.</p>
      ) : guest === "loading" ? (
        <div className="flex flex-col gap-2 py-1.5" aria-label="Loading their totals">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="bg-muted h-5 animate-pulse rounded" />
          ))}
        </div>
      ) : guest === "error" ? (
        <p className="text-muted-foreground py-1.5 text-sm">Their totals didn&apos;t load.</p>
      ) : guest ? (
        <dl className="flex flex-col">
          {CUSTOMER_COLUMNS.map((col) => (
            <Line key={col.label} label={col.label === "Credit" ? "Credit (you owe)" : col.label} value={col.text(guest, timezone)} />
          ))}
        </dl>
      ) : null}
    </RowModal>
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
    <Card className="flex min-w-0 flex-col p-0 sm:p-0">
      {customer ? (
        <FilterBanner text={`Showing ${events[0]?.person.name ?? "this guest"}'s views`} clearHref={`/places/${encodeURIComponent(placeId)}/views`} />
      ) : null}
      <ul className="divide-border divide-y">
        {events.length === 0 ? (
          <li className={cn(ROW, "text-muted-foreground")}>{customer ? "Nothing matches this filter." : "No views yet."}</li>
        ) : null}
        {events.map((event, i) => (
          <EventRow key={`${i}|${event.kind}|${event.at}`} event={event} timezone={timezone} onOpen={() => modal.open(eventId(event))} />
        ))}
        {next ? (
          <li className={ROW}>
            <button
              type="button"
              disabled={busy}
              onClick={() => void more()}
              className="border-border hover:bg-muted h-9 shrink-0 rounded-full border px-4 text-sm font-semibold transition-colors disabled:opacity-40"
            >
              {busy ? "Loading…" : "Show more"}
            </button>
          </li>
        ) : null}
      </ul>
      {error ? <p className={cn(ERROR_BOX_CLASS, "mx-5 mb-4 sm:mx-6")}>{error}</p> : null}
      {open ? <EventModal placeId={placeId} event={open} timezone={timezone} onClose={modal.close} /> : null}
    </Card>
  );
}
