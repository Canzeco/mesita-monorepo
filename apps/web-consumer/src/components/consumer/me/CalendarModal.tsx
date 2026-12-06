"use client";

// Bookings' Calendar chip, /reservations/calendar (MESITA-5201, Pato: "for
// calendar don't create an extra page"; its own page /me/integrations/calendar
// before, MESITA-3954). Connected state MESITA-4041, Pato:
// "actually put toggles or something … to understand that calendar is
// connected"). Each calendar has its own private feed link:
//   not connected  (it never read its link)  → Add: that calendar's own
//                  subscribe page; the row turns Connected once it reads it
//   connected      → a switch and when it last synced. Off = its link serves
//                  an empty calendar, so Mesita's tables leave it on its
//                  next sync; on again brings them back. Off asks first
//                  (MESITA-4400); on does not
// Make new links is one quiet link on the grey under the card (MESITA-4400,
// Pato: "why add new links like that??? maybe just one link on the
// background"), not a card of its own.
// Me › Settings › Integrations' Calendar row opens the same tab.

import { useState, useSyncExternalStore } from "react";
import { CalendarMark } from "@/components/shared/calendar-marks";
import {
  ME_BUTTON_CLASS,
  RowDivider,
  SettingsGroup,
  Switch,
} from "@/components/consumer/me/settings-rows";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import {
  apiGetCalendarFeeds,
  CALENDAR_FEEDS_KEY,
  type CalendarFeed,
  type CalendarFeeds,
  type CalendarKind,
  subscribeUrl,
} from "@/lib/api/calendar";
import { calendarOrder } from "@/lib/add-to-calendar";
import { readCached, writeCached } from "@/lib/screen-cache";
import { toast } from "@/lib/toast";
import {
  SHEET_BODY_CLASS,
  SHEET_CANCEL_BUTTON_CLASS,
  SHEET_TITLE_CLASS,
} from "@/lib/ui-classes";
import { syncedLabel, useCalendarFeeds } from "@/lib/use-calendar-feeds";
import { errMsg } from "@/lib/utils";
import { useT } from "@/i18n/useT";

const KEY = CALENDAR_FEEDS_KEY;
const ROW_CLASS = "flex w-full items-center gap-3 px-4 py-3 text-left";

const CALENDARS: Array<{ kind: CalendarKind; label: string; app: string }> = [
  { kind: "google", label: "Google Calendar", app: "Google Calendar" },
  { kind: "apple", label: "Apple Calendar", app: "Apple Calendar" },
  { kind: "outlook", label: "Outlook", app: "Outlook" },
];

function Mark({ kind }: { kind: CalendarKind }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center" aria-hidden>
      <CalendarMark kind={kind} size={32} />
    </span>
  );
}

function Text({ label, sub }: { label: string; sub: string }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="block text-sm font-semibold">{label}</span>
      <span className="text-muted-foreground type-label block truncate">{sub}</span>
    </span>
  );
}

function CalendarRow({
  kind,
  label,
  app,
  feed,
  pending,
  added,
  onAdd,
  onSwitch,
}: {
  kind: CalendarKind;
  label: string;
  app: string;
  feed: CalendarFeed | null;
  pending: boolean;
  added: boolean;
  onAdd: () => void;
  onSwitch: (on: boolean) => void;
}) {
  const t = useT();
  // Still loading: the row, dimmed, with nothing to press.
  if (!feed) {
    return (
      <div className={`${ROW_CLASS} opacity-60`} aria-busy>
        <Mark kind={kind} />
        <Text label={label} sub={t("bookings.calendar.checking")} />
      </div>
    );
  }

  // Connected: it has read its link at least once. The whole row flips it.
  if (feed.last_read_at) {
    return (
      <button
        type="button"
        role="switch"
        aria-checked={feed.on}
        disabled={pending}
        onClick={() => onSwitch(!feed.on)}
        className={`${ROW_CLASS} hover:bg-muted transition disabled:opacity-60`}
        data-calendar-switch={kind}
      >
        <Mark kind={kind} />
        <Text
          label={label}
          sub={feed.on ? syncedLabel(feed.last_read_at) : t("bookings.calendar.off", { app })}
        />
        <Switch on={feed.on} />
      </button>
    );
  }

  // Not connected yet: Add opens the calendar's own subscribe page. Once it
  // reads the link, the row turns into the switch above.
  return (
    <div className={ROW_CLASS} data-calendar-add={kind}>
      <Mark kind={kind} />
      <Text label={label} sub={added ? t("bookings.calendar.finish", { app }) : t("bookings.calendar.notConnected")} />
      <a
        href={subscribeUrl(kind, feed.url)}
        target="_blank"
        rel="noreferrer"
        onClick={onAdd}
        className={`${ME_BUTTON_CLASS} bg-foreground text-paper flex shrink-0 items-center px-4`}
      >
        Add
      </a>
    </div>
  );
}

const noSubscribe = () => () => {};
const userAgent = () => navigator.userAgent;
const serverAgent = () => "";

/** The calendars and their dialogs, drawn in Bookings' body under its bar. */
export function CalendarPanel() {
  const t = useT();
  // The phone's own calendar first (MESITA-4355): Apple on an iPhone, iPad
  // or Mac, Google elsewhere; Outlook last.
  const ua = useSyncExternalStore(noSubscribe, userAgent, serverAgent);
  const calendars = calendarOrder(ua).map((k) => CALENDARS.find((c) => c.kind === k)!);
  const feeds = useCalendarFeeds();
  const { getSupabase } = feeds;
  const [added, setAdded] = useState<Partial<Record<CalendarKind, boolean>>>({});
  // Each calendar's flip runs on its own: two flipped quickly both stay
  // pending, and a failure rolls back only its own row (MESITA-6050).
  const [pending, setPending] = useState<ReadonlySet<CalendarKind>>(() => new Set());
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [turnOff, setTurnOff] = useState<{ kind: CalendarKind; app: string } | null>(null);
  const data = feeds.data;
  const { reload } = feeds;

  const flip = async (kind: CalendarKind, app: string, on: boolean) => {
    if (!data || pending.has(kind)) return;
    const before = data[kind];
    setPending((cur) => new Set(cur).add(kind));
    // Every write reads the cache as it is now, so another row's flip in
    // flight is never overwritten.
    const putRow = (row: CalendarFeed) => {
      const now = readCached<CalendarFeeds>(KEY);
      if (now) writeCached(KEY, { ...now, [kind]: row });
    };
    putRow({ ...before, on });
    try {
      const fresh = await apiGetCalendarFeeds(getSupabase(), { set: { calendar: kind, on } });
      putRow(fresh[kind]);
      toast.success(on ? t("bookings.calendar.isOn", { app }) : t("bookings.calendar.isOff", { app }));
    } catch (e) {
      putRow(before);
      toast.error(errMsg(e, t("bookings.calendar.changeFailed")));
    } finally {
      setPending((cur) => {
        const next = new Set(cur);
        next.delete(kind);
        return next;
      });
    }
  };

  const reset = async () => {
    setBusy(true);
    try {
      writeCached(KEY, await apiGetCalendarFeeds(getSupabase(), { reset: true }));
      setAdded({});
      setConfirm(false);
      toast.success(t("bookings.calendar.linksMade"));
    } catch (e) {
      toast.error(errMsg(e, t("bookings.calendar.linksFailed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-4 p-4">
        {/* Google, Apple and Outlook only (MESITA-3964, Pato: "No other
            calendar must be enabled"): no copy-the-link row for other apps. */}
        <SettingsGroup title={t("bookings.calendar.yours")}>
          {calendars.map(({ kind, label, app }, i) => (
            <div key={kind}>
              {i > 0 && <RowDivider />}
              <CalendarRow
                kind={kind}
                label={label}
                app={app}
                feed={data?.[kind] ?? null}
                pending={pending.has(kind)}
                added={!!added[kind]}
                onAdd={() => setAdded((a) => ({ ...a, [kind]: true }))}
                onSwitch={(on) => (on ? flip(kind, app, true) : setTurnOff({ kind, app }))}
              />
            </div>
          ))}
        </SettingsGroup>
        <button
          type="button"
          disabled={!data}
          onClick={() => setConfirm(true)}
          className="text-muted-foreground type-label self-center underline underline-offset-2 transition disabled:opacity-60"
        >
          Make new links
        </button>
        {feeds.error && (
          <button type="button" onClick={reload} className="text-muted-foreground type-label underline">
            {t("bookings.calendar.loadFailed")}
          </button>
        )}
      </div>
      <LocalDialog open={confirm} onClose={() => !busy && setConfirm(false)} ariaLabel="Make new links">
        <div className={SHEET_BODY_CLASS}>
          <h2 className={SHEET_TITLE_CLASS}>{t("bookings.calendar.linksTitle")}</h2>
          <p className="text-muted-foreground type-body mt-2 leading-snug">
            {t("bookings.calendar.linksBody")}
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setConfirm(false)}
              disabled={busy}
              className={`${SHEET_CANCEL_BUTTON_CLASS} disabled:opacity-60`}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={reset}
              disabled={busy}
              className="bg-foreground text-paper flex flex-1 items-center justify-center rounded-lg py-3 text-sm font-semibold transition disabled:opacity-60"
            >
              {busy ? "Making…" : "Make new links"}
            </button>
          </div>
        </div>
      </LocalDialog>
      <LocalDialog open={turnOff !== null} onClose={() => setTurnOff(null)} ariaLabel={t("bookings.calendar.turnOffLabel")}>
        <div className={SHEET_BODY_CLASS}>
          <h2 className={SHEET_TITLE_CLASS}>{t("bookings.calendar.turnOffTitle", { app: turnOff?.app ?? "" })}</h2>
          <p className="text-muted-foreground type-body mt-2 leading-snug">
            {t("bookings.calendar.turnOffBody", { app: turnOff?.app ?? "" })}
          </p>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={() => setTurnOff(null)} className={SHEET_CANCEL_BUTTON_CLASS}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                if (turnOff) void flip(turnOff.kind, turnOff.app, false);
                setTurnOff(null);
              }}
              className="bg-foreground text-paper flex flex-1 items-center justify-center rounded-lg py-3 text-sm font-semibold transition"
            >
              Turn off
            </button>
          </div>
        </div>
      </LocalDialog>
    </>
  );
}
