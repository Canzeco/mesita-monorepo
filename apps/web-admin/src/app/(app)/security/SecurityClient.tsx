"use client";

// System › Limits (MESITA-5756; Genesis M3, point 24: "manual limits on
// specific actions in the app, to prevent abuse. Keep suspension as the
// strictest limit"). Every limit comes from admin-limits-list with its number,
// window, switch and hits; one number or switch saves through admin-limit-set
// against the version the page read, and a 409 asks for a reload. Under the
// limits, the latest hits (as many as the server says). Suspension stays as the strictest limit, with
// Reinstate (MESITA-4899). Closed tickets show only while there are some: no
// waiter codes close tickets since MESITA-5464.
//
// Design pass (MESITA-5725), look only: each limit is one row at every width, its columns lined up from lg
// (name and window, the number with its unit "per 1 hour", the switch with On
// or Off in words, the hits), so a number field is never squeezed into a
// scrolling table at 375 px. Below md the hits, the suspended guests and the
// closed tickets are stacked rows; from md they are the kit Table. A failed
// read shows only its notice with Reload, never a notice and an empty state.
//
// MESITA-5896: each limit's name says what it counts and whose count it is
// ("Voucher purchases per guest"); its window is said once, beside the
// number. The limits grid is an ARIA table, its column labels read by a
// screen reader. A reinstatement whose re-read fails marks that guest
// reinstated on the page and says the list may be out of date, with Reload.

import { useState } from "react";
import {
  ClockCounterClockwiseIcon,
  GaugeIcon,
  ProhibitIcon,
  UserMinusIcon,
} from "@phosphor-icons/react";
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Notice,
  NumberCell,
  SectionCard,
  Switch,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { formatDateTime, formatShortDate } from "@/lib/format";
import {
  listLimits,
  listSecurity,
  reinstateGuest,
  setLimit,
  type AdminLimit,
  type Closure,
  type LimitHit,
  type Suspension,
} from "./actions";

type Limits = { limits: AdminLimit[]; hits: LimitHit[]; hitsCap: number | null };

/** 3600 → "1 hour", 86400 → "1 day", 2592000 → "30 days". */
function windowLabel(seconds: number | null): string {
  if (seconds == null) return "—";
  const units: [number, string][] = [
    [86_400, "day"],
    [3_600, "hour"],
    [60, "minute"],
  ];
  for (const [size, unit] of units) {
    if (seconds % size === 0) {
      const n = seconds / size;
      return `${n} ${unit}${n === 1 ? "" : "s"}`;
    }
  }
  return `${seconds} seconds`;
}

/** A hash is 64 characters: the first 12 tell two subjects apart on a phone; the whole value is in the tooltip. */
function shortSubject(subject: string): string {
  return subject.length > 16 ? `${subject.slice(0, 12)}…` : subject;
}

/** "1 thing" / "3 things": the count a card's right slot shows. */
function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** The phone list frame the hits, suspensions and closures share below md. */
const STACK_CLASS = "divide-border flex flex-col divide-y md:hidden";
const STACK_ROW_CLASS =
  "flex min-w-0 flex-col gap-1 py-3 text-sm first:pt-0 last:pb-0";

function LimitsCard({
  initial,
  loadError,
}: {
  initial: Limits | null;
  loadError: string | null;
}) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(
    loadError ? `Couldn't load the limits: ${loadError}` : null,
  );
  const [stale, setStale] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const reload = async () => {
    setPending("reload");
    const r = await listLimits();
    setPending(null);
    if (!r.ok) return setError(`Couldn't load the limits: ${r.error}`);
    setData({ limits: r.limits, hits: r.hits, hitsCap: r.hitsCap });
    setDrafts({});
    setStale(false);
    setError(null);
  };

  const save = async (
    limit: AdminLimit,
    change: { max?: number; enabled?: boolean },
  ) => {
    if (!limit.updated_at) return;
    setPending(limit.key);
    setError(null);
    setSaved(null);
    const r = await setLimit(limit.key, change, limit.updated_at);
    setPending(null);
    if (!r.ok) {
      setStale(r.conflict);
      return setError(r.error);
    }
    setData((d) =>
      d
        ? {
            ...d,
            limits: d.limits.map((l) =>
              l.key === limit.key
                ? {
                    ...l,
                    max: r.limit.max,
                    enabled: r.limit.enabled,
                    updated_at: r.limit.updated_at,
                  }
                : l,
            ),
          }
        : d,
    );
    // A switch save leaves an unsaved number in place; only a number save clears it.
    if (change.max !== undefined)
      setDrafts(({ [limit.key]: _done, ...rest }) => rest);
    setSaved(limit.key);
  };

  const nameOf = (key: string) =>
    data?.limits.find((l) => l.key === key)?.name ?? key;
  const busy = pending !== null;

  return (
    <>
      <SectionCard
        icon={<GaugeIcon aria-hidden />}
        title="Limits"
        subtitle="Each one counts an action inside its window. Past the number, the app refuses the action and logs a hit. A saved number counts from the next action."
        right={
          data && data.limits.length > 0 ? (
            <Chip>{count(data.limits.length, "limit", "limits")}</Chip>
          ) : null
        }
      >
        {error ? (
          <Notice tone={stale ? "warning" : "error"} className="mt-4">
            <span className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 break-words">{error}</span>
              {stale || !data ? (
                <Button
                  tone="secondary"
                  size="sm"
                  onClick={reload}
                  disabled={pending === "reload"}
                >
                  Reload
                </Button>
              ) : null}
            </span>
          </Notice>
        ) : null}
        {!data ? null : data.limits.length === 0 ? (
          <EmptyState className="mt-4">No limit is defined.</EmptyState>
        ) : (
          <div className="mt-4">
            <div role="table" aria-label="Limits">
              <div role="rowgroup">
                <div
                  role="row"
                  className="text-muted-foreground type-label border-border hidden gap-4 border-b pb-2 font-semibold lg:grid lg:grid-cols-[minmax(0,1fr)_18rem_7rem_9rem]"
                >
                  <span role="columnheader">Limit</span>
                  <span role="columnheader">Number</span>
                  <span role="columnheader">On</span>
                  <span role="columnheader" className="text-right">
                    Hits
                  </span>
                </div>
              </div>
              <div
                role="rowgroup"
                className="divide-border flex flex-col divide-y"
              >
                {data.limits.map((l) => {
                  const draft = drafts[l.key];
                  const dirty = draft !== undefined && draft !== l.max;
                  return (
                    <div
                      role="row"
                      key={l.key}
                      data-limit={l.key}
                      className="grid min-w-0 grid-cols-1 gap-3 py-4 text-sm first:pt-3 last:pb-0 lg:grid-cols-[minmax(0,1fr)_18rem_7rem_9rem] lg:items-center lg:gap-4"
                    >
                      <div role="cell" className="min-w-0">
                        <p className="font-semibold break-words">{l.name}</p>
                        {/* A set number already says its window beside it ("per 1 hour"); say it here only when it cannot. */}
                        {l.max == null ? (
                          <p className="text-muted-foreground type-meta">
                            {l.window_seconds == null
                              ? "No window yet"
                              : `Counted per ${windowLabel(l.window_seconds)}`}
                          </p>
                        ) : null}
                      </div>

                      <div
                        role="cell"
                        className="flex flex-wrap items-center gap-2"
                      >
                        {l.max == null ? (
                          <Chip tone="warning">Not set up</Chip>
                        ) : (
                          <>
                            <NumberCell
                              ariaLabel={`${l.name}, number`}
                              value={draft ?? l.max}
                              min={1}
                              max={l.ceiling}
                              onChange={(v) => {
                                setSaved(null);
                                setDrafts((d) => ({ ...d, [l.key]: v }));
                              }}
                              disabled={busy}
                            />
                            <span className="text-muted-foreground whitespace-nowrap">
                              {l.window_seconds == null
                                ? "No window yet"
                                : `per ${windowLabel(l.window_seconds)}`}
                            </span>
                            {dirty ? (
                              <Button
                                size="sm"
                                onClick={() => save(l, { max: draft })}
                                disabled={busy}
                              >
                                Save
                              </Button>
                            ) : saved === l.key ? (
                              <Chip tone="success">Saved</Chip>
                            ) : null}
                          </>
                        )}
                      </div>

                      <div role="cell" className="flex items-center gap-2">
                        {l.enabled == null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <>
                            <Switch
                              label={`${l.name}, on`}
                              checked={l.enabled}
                              onCheckedChange={(next) =>
                                save(l, { enabled: next })
                              }
                              pending={pending === l.key}
                              disabled={busy}
                            />
                            {l.enabled ? (
                              <Chip tone="success" dot>
                                On
                              </Chip>
                            ) : (
                              <Chip>Off</Chip>
                            )}
                          </>
                        )}
                      </div>

                      <p
                        role="cell"
                        className="text-muted-foreground tabular-nums lg:text-right"
                      >
                        <span className="text-foreground font-semibold">
                          {l.hits_24h}
                        </span>{" "}
                        in 24 h ·{" "}
                        <span className="text-foreground font-semibold">
                          {l.hits_7d}
                        </span>{" "}
                        in 7 days
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </SectionCard>

      <SectionCard
        icon={<ProhibitIcon aria-hidden />}
        title="Recent hits"
        subtitle={`${data?.hitsCap ? `The last ${data.hitsCap} actions` : "The latest actions"} a limit refused. The subject is an id or a hash, never a phone number.`}
        right={
          data && data.hits.length > 0 ? (
            <Chip>{count(data.hits.length, "hit", "hits")}</Chip>
          ) : null
        }
      >
        {!data ? (
          <p className="text-muted-foreground mt-4 text-sm">
            The hits load with the limits above.
          </p>
        ) : data.hits.length === 0 ? (
          <EmptyState className="mt-4">No limit has been hit.</EmptyState>
        ) : (
          <div className="mt-4">
            <ul className={STACK_CLASS}>
              {data.hits.map((h, i) => (
                <li
                  key={`${h.at}-${h.subject}-${i}`}
                  className={STACK_ROW_CLASS}
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="min-w-0 font-semibold break-words">
                      {nameOf(h.key)}
                    </span>
                    <span className="text-muted-foreground whitespace-nowrap">
                      {formatDateTime(h.at)}
                    </span>
                  </div>
                  <span
                    className="text-muted-foreground font-mono text-xs"
                    title={h.subject}
                  >
                    {shortSubject(h.subject)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <Tr>
                    <Th>Limit</Th>
                    <Th>When</Th>
                    <Th>Subject</Th>
                  </Tr>
                </THead>
                <TBody>
                  {data.hits.map((h, i) => (
                    <Tr key={`${h.at}-${h.subject}-${i}`}>
                      <Td className="font-semibold">{nameOf(h.key)}</Td>
                      <Td className="whitespace-nowrap">
                        {formatDateTime(h.at)}
                      </Td>
                      <Td className="font-mono text-xs" title={h.subject}>
                        {shortSubject(h.subject)}
                      </Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          </div>
        )}
      </SectionCard>
    </>
  );
}

export function SecurityClient({
  initial,
  loadError,
  initialLimits,
  limitsError,
}: {
  initial: {
    suspensions: Suspension[];
    closures: Closure[];
    closuresCap: number | null;
    suspensionsCap: number | null;
    suspensionsCapped: boolean;
  } | null;
  loadError: string | null;
  initialLimits: Limits | null;
  limitsError: string | null;
}) {
  const [data, setData] = useState(initial);
  const [readError, setReadError] = useState<string | null>(
    loadError ? `Couldn't load the suspended guests: ${loadError}` : null,
  );
  const [reloading, setReloading] = useState(false);
  const [asking, setAsking] = useState<Suspension | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const reload = async () => {
    setReloading(true);
    const next = await listSecurity();
    setReloading(false);
    if (!next.ok)
      return setReadError(`Couldn't load the suspended guests: ${next.error}`);
    setData(next);
    setReadError(null);
  };

  const reinstate = async () => {
    if (!asking) return;
    setError(null);
    const r = await reinstateGuest(asking.id);
    if (!r.ok) return setError(r.error);
    const next = await listSecurity();
    if (next.ok) {
      setData(next);
      setReadError(null);
    } else {
      // The reinstatement saved; only the re-read failed. The row says so
      // itself instead of still offering Reinstate, and the list says it may
      // be out of date (MESITA-5896).
      const at = new Date().toISOString();
      setData((d) =>
        d
          ? {
              ...d,
              suspensions: d.suspensions.map((s) =>
                s.id === asking.id
                  ? { ...s, reinstated_at: s.reinstated_at ?? at }
                  : s,
              ),
            }
          : d,
      );
      setReadError(
        `This list may be out of date: couldn't reload it (${next.error}).`,
      );
    }
    setDone(`${asking.guest} is reinstated.`);
    setAsking(null);
  };

  const ask = (s: Suspension) => {
    setError(null);
    setDone(null);
    setAsking(s);
  };

  const active = data
    ? data.suspensions.filter((s) => !s.reinstated_at).length
    : 0;

  const action = (s: Suspension) =>
    s.reinstated_at ? (
      <Chip>{`Reinstated ${formatShortDate(s.reinstated_at)}`}</Chip>
    ) : (
      <Button tone="secondary" size="sm" onClick={() => ask(s)}>
        Reinstate
      </Button>
    );

  return (
    <>
      <LimitsCard initial={initialLimits} loadError={limitsError} />

      <SectionCard
        icon={<UserMinusIcon aria-hidden />}
        title="Suspended guests"
        subtitle="The strictest limit: a suspended guest keeps their credits but can't use the app until reinstated here."
        right={
          data && active > 0 ? (
            <Chip tone="danger">{`${active} suspended`}</Chip>
          ) : null
        }
      >
        {readError ? (
          <Notice className="mt-4">
            <span className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 break-words">{readError}</span>
              <Button
                tone="secondary"
                size="sm"
                onClick={reload}
                disabled={reloading}
              >
                Reload
              </Button>
            </span>
          </Notice>
        ) : null}
        {done ? (
          <Notice tone="success" className="mt-4">
            {done}
          </Notice>
        ) : null}
        {!data ? null : data.suspensions.length === 0 ? (
          <EmptyState className="mt-4">Nobody has been suspended.</EmptyState>
        ) : (
          <div className="mt-4">
            <ul className={STACK_CLASS}>
              {data.suspensions.map((s) => (
                <li key={s.id} className={STACK_ROW_CLASS}>
                  <span className="font-semibold break-words">{s.guest}</span>
                  <span className="text-muted-foreground break-words">
                    {s.place ?? "No restaurant"}
                  </span>
                  <span className="text-muted-foreground tabular-nums">
                    {`${count(s.closures, "ticket", "tickets")} closed · suspended ${formatShortDate(s.suspended_at)}`}
                  </span>
                  <div className="mt-2">{action(s)}</div>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table>
                <THead>
                  <Tr>
                    <Th>Guest</Th>
                    <Th>Restaurant</Th>
                    <Th numeric>Tickets closed</Th>
                    <Th>Suspended</Th>
                    <Th numeric>Action</Th>
                  </Tr>
                </THead>
                <TBody>
                  {data.suspensions.map((s) => (
                    <Tr key={s.id}>
                      <Td className="font-semibold">{s.guest}</Td>
                      <Td>{s.place ?? "—"}</Td>
                      <Td numeric>{s.closures}</Td>
                      <Td className="whitespace-nowrap">
                        {formatShortDate(s.suspended_at)}
                      </Td>
                      <Td numeric>{action(s)}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            </div>
          </div>
        )}
        {data?.suspensionsCapped ? (
          <p className="text-muted-foreground type-meta mt-3">
            {data.suspensionsCap ? `Showing the latest ${data.suspensionsCap} suspended guests.` : "Showing the latest suspended guests."}
          </p>
        ) : null}
      </SectionCard>

      {data && data.closures.length > 0 ? (
        <ClosuresCard closures={data.closures} cap={data.closuresCap} />
      ) : null}

      <ConfirmDialog
        open={asking !== null}
        error={error}
        title="Reinstate this guest?"
        body={
          asking ? (
            <p className="text-sm">
              {asking.guest} can use Mesita again, and their closed tickets
              count from zero.
            </p>
          ) : null
        }
        confirmLabel="Reinstate"
        onConfirm={reinstate}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}

/** Tickets closed against a guest: shown only while there are some, since
 *  no waiter code closes a ticket any more (MESITA-5464). */
function ClosuresCard({ closures, cap }: { closures: Closure[]; cap: number | null }) {
  return (
    <SectionCard
      icon={<ClockCounterClockwiseIcon aria-hidden />}
      title="Closed tickets"
      subtitle={cap ? `The last ${cap} closed tickets.` : "The latest closed tickets."}
      right={
        <Chip>{count(closures.length, "ticket", "tickets")}</Chip>
      }
    >
      <div className="mt-4">
        <ul className={STACK_CLASS}>
          {closures.map((c) => (
            <li key={c.id} className={STACK_ROW_CLASS}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="min-w-0 font-semibold break-words">
                  {c.guest}
                </span>
                <span className="text-muted-foreground whitespace-nowrap">
                  {formatShortDate(c.created_at)}
                </span>
              </div>
              <span className="text-muted-foreground break-words">
                {c.place ?? "No restaurant"}
              </span>
            </li>
          ))}
        </ul>
        <div className="hidden md:block">
          <Table>
            <THead>
              <Tr>
                <Th>Guest</Th>
                <Th>Restaurant</Th>
                <Th>Closed</Th>
              </Tr>
            </THead>
            <TBody>
              {closures.map((c) => (
                <Tr key={c.id}>
                  <Td className="font-semibold">{c.guest}</Td>
                  <Td>{c.place ?? "—"}</Td>
                  <Td className="whitespace-nowrap">
                    {formatShortDate(c.created_at)}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      </div>
    </SectionCard>
  );
}
