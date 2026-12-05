"use client";

// A confirmed booking's "Keep in your calendar" (MESITA-5308, Pato: "only
// save when confirmed … if it was monday and now is friday, delete monday
// from calendar and put it on friday"). It replaces the one-off "Add to your
// calendar" copy (MESITA-4355), which never updated: a moved table stayed on
// its old day. A tap here subscribes that calendar to the guest's feed (the
// same links as Bookings' Calendar tab), so every confirmed table appears,
// moves and leaves on its own. Once a calendar has read its link, the panel
// says so instead of offering it again.

import { useState, useSyncExternalStore } from "react";
import { PushLink } from "@/components/consumer/nav/PushLink";
import { CalendarMark } from "@/components/shared/calendar-marks";
import { PANEL_CLASS, PanelHeading } from "@/components/shared/Panel";
import { calendarOrder } from "@/lib/add-to-calendar";
import {
  apiGetCalendarFeeds,
  CALENDAR_FEEDS_KEY,
  type CalendarKind,
  subscribeUrl,
} from "@/lib/api/calendar";
import { href } from "@/lib/routes/href";
import { writeCached } from "@/lib/screen-cache";
import { toast } from "@/lib/toast";
import { syncedLabel, useCalendarFeeds } from "@/lib/use-calendar-feeds";
import { cn, errMsg } from "@/lib/utils";
import { useT } from "@/i18n/useT";

const APP: Record<CalendarKind, string> = {
  google: "Google Calendar",
  apple: "Apple Calendar",
  outlook: "Outlook",
};

const LABEL: Record<CalendarKind, string> = {
  google: "Google",
  apple: "Apple",
  outlook: "Outlook",
};

const noSubscribe = () => () => {};
const userAgent = () => navigator.userAgent;
const serverAgent = () => "";

const BUTTON_CLASS =
  "border-foreground/20 hover:bg-muted flex flex-col items-center gap-2 rounded-xl border px-2 py-3 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-60";

export function KeepInCalendar() {
  const t = useT();
  const ua = useSyncExternalStore(noSubscribe, userAgent, serverAgent);
  const feeds = useCalendarFeeds();
  const { data, getSupabase } = feeds;
  const [added, setAdded] = useState<CalendarKind | null>(null);
  const [pending, setPending] = useState<CalendarKind | null>(null);
  const order = calendarOrder(ua);

  // Connected and on: this table is already there and follows every change.
  const live = data ? order.filter((k) => data[k].last_read_at && data[k].on) : [];

  // Connected once, switched off: turning it back on is the whole fix.
  const turnOn = async (kind: CalendarKind) => {
    if (!data) return;
    setPending(kind);
    try {
      writeCached(
        CALENDAR_FEEDS_KEY,
        await apiGetCalendarFeeds(getSupabase(), { set: { calendar: kind, on: true } }),
      );
      toast.success(t("bookings.calendar.isOn", { app: APP[kind] }));
    } catch (e) {
      toast.error(errMsg(e, t("bookings.calendar.changeFailed")));
    } finally {
      setPending(null);
    }
  };

  return (
    <section className={cn(PANEL_CLASS, "p-4")} data-keep-in-calendar>
      <PanelHeading>{t("bookings.calendar.keepTitle")}</PanelHeading>
      {live.length > 0 ? (
        <div className="mt-3 flex flex-col gap-3">
          {live.map((kind) => (
            <div key={kind} className="flex items-center gap-3" data-calendar-live={kind}>
              <CalendarMark kind={kind} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">{t("bookings.calendar.inYour", { app: APP[kind] })}</span>
                <span className="text-muted-foreground type-label block truncate">
                  {syncedLabel(data![kind].last_read_at!)}
                </span>
              </span>
            </div>
          ))}
          <p className="text-muted-foreground type-label">
            {t("bookings.calendar.updatesThere")}{" "}
            <PushLink href={href("reservationsCalendar")} className="underline underline-offset-2">
              Calendars
            </PushLink>
          </p>
        </div>
      ) : (
        <>
          <p className="text-muted-foreground type-label mt-1">
            {added
              ? t("bookings.calendar.finishOnce", { app: APP[added] })
              : t("bookings.calendar.keepExplain")}
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {order.map((kind) => {
              const feed = data?.[kind];
              if (feed?.last_read_at && !feed.on) {
                return (
                  <button
                    key={kind}
                    type="button"
                    disabled={pending === kind}
                    onClick={() => void turnOn(kind)}
                    data-keep-in-calendar-kind={kind}
                    className={BUTTON_CLASS}
                  >
                    <CalendarMark kind={kind} size={32} />
                    {LABEL[kind]}
                  </button>
                );
              }
              return feed ? (
                <a
                  key={kind}
                  href={subscribeUrl(kind, feed.url)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setAdded(kind)}
                  data-keep-in-calendar-kind={kind}
                  className={BUTTON_CLASS}
                >
                  <CalendarMark kind={kind} size={32} />
                  {LABEL[kind]}
                </a>
              ) : (
                <span key={kind} className={cn(BUTTON_CLASS, "opacity-60")} aria-busy>
                  <CalendarMark kind={kind} size={32} />
                  {LABEL[kind]}
                </span>
              );
            })}
          </div>
          {feeds.error && (
            <button type="button" onClick={feeds.reload} className="text-muted-foreground type-label mt-2 underline">
              {t("bookings.calendar.loadFailed")}
            </button>
          )}
        </>
      )}
    </section>
  );
}
