"use client";

// Security › Limits (MESITA-5756; Genesis M3, point 24: "manual limits on
// specific actions in the app, to prevent abuse. Keep suspension as the
// strictest limit"). Every limit comes from admin-limits-list with its number,
// window, switch and hits; one number or switch saves through admin-limit-set
// against the version the page read, and a 409 asks for a reload. Under the
// table, the last 50 hits. Suspension stays as the strictest limit, with
// Reinstate (MESITA-4899). Closed tickets show only while there are some: no
// waiter codes close tickets since MESITA-5464.

import { useState } from "react";
import { ClockCounterClockwiseIcon, GaugeIcon, ProhibitIcon, UserMinusIcon } from "@phosphor-icons/react";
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

type Limits = { limits: AdminLimit[]; hits: LimitHit[] };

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

function LimitsCard({ initial, loadError }: { initial: Limits | null; loadError: string | null }) {
  const [data, setData] = useState(initial);
  const [error, setError] = useState<string | null>(loadError ? `Couldn't load the limits: ${loadError}` : null);
  const [stale, setStale] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const reload = async () => {
    setPending("reload");
    const r = await listLimits();
    setPending(null);
    if (!r.ok) return setError(`Couldn't load the limits: ${r.error}`);
    setData({ limits: r.limits, hits: r.hits });
    setDrafts({});
    setStale(false);
    setError(null);
  };

  const save = async (limit: AdminLimit, change: { max?: number; enabled?: boolean }) => {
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
              l.key === limit.key ? { ...l, max: r.limit.max, enabled: r.limit.enabled, updated_at: r.limit.updated_at } : l,
            ),
          }
        : d,
    );
    // A switch save leaves an unsaved number in place; only a number save clears it.
    if (change.max !== undefined) setDrafts(({ [limit.key]: _done, ...rest }) => rest);
    setSaved(limit.key);
  };

  const nameOf = (key: string) => data?.limits.find((l) => l.key === key)?.name ?? key;

  return (
    <>
      <SectionCard
        icon={<GaugeIcon aria-hidden />}
        title="Limits"
        subtitle="Each one counts an action inside its window. Past the number, the app refuses the action and logs a hit. A saved number counts from the next action."
      >
        {error ? (
          <Notice tone={stale ? "warning" : "error"} className="mt-4">
            <span className="flex flex-wrap items-center gap-3">
              <span>{error}</span>
              {stale || !data ? (
                <Button tone="secondary" size="sm" onClick={reload} disabled={pending === "reload"}>
                  Reload
                </Button>
              ) : null}
            </span>
          </Notice>
        ) : null}
        <div className="mt-4">
          {!data || data.limits.length === 0 ? (
            <EmptyState>{data ? "No limit is defined." : "Couldn't load the limits. Reload the page."}</EmptyState>
          ) : (
            <Table className="min-w-[720px]">
              <THead>
                <Tr>
                  <Th>Limit</Th>
                  <Th>Window</Th>
                  <Th numeric>Number</Th>
                  <Th>On</Th>
                  <Th numeric>Hits, 24 h</Th>
                  <Th numeric>Hits, 7 days</Th>
                </Tr>
              </THead>
              <TBody>
                {data.limits.map((l) => {
                  const draft = drafts[l.key];
                  const dirty = draft !== undefined && draft !== l.max;
                  const busy = pending !== null;
                  return (
                    <Tr key={l.key} data-limit={l.key}>
                      <Td className="font-semibold">{l.name}</Td>
                      <Td className="whitespace-nowrap">{windowLabel(l.window_seconds)}</Td>
                      <Td numeric>
                        {l.max == null ? (
                          <Chip tone="warning">Not set up</Chip>
                        ) : (
                          <span className="flex items-center justify-end gap-2">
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
                            {dirty ? (
                              <Button size="sm" onClick={() => save(l, { max: draft })} disabled={busy}>
                                Save
                              </Button>
                            ) : saved === l.key ? (
                              <Chip tone="success">Saved</Chip>
                            ) : null}
                          </span>
                        )}
                      </Td>
                      <Td>
                        {l.enabled == null ? (
                          "—"
                        ) : (
                          <Switch
                            label={`${l.name}, on`}
                            checked={l.enabled}
                            onCheckedChange={(next) => save(l, { enabled: next })}
                            pending={pending === l.key}
                            disabled={busy}
                          />
                        )}
                      </Td>
                      <Td numeric>{l.hits_24h}</Td>
                      <Td numeric>{l.hits_7d}</Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          )}
        </div>
      </SectionCard>

      <SectionCard icon={<ProhibitIcon aria-hidden />} title="Recent hits" subtitle="The last 50 actions a limit refused. The subject is an id or a hash, never a phone number.">
        <div className="mt-4">
          {!data || data.hits.length === 0 ? (
            <EmptyState>{data ? "No limit has been hit." : "Couldn't load the hits. Reload the page."}</EmptyState>
          ) : (
            <Table className="min-w-[560px]">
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
                    <Td className="whitespace-nowrap">{formatDateTime(h.at)}</Td>
                    <Td className="font-mono text-xs" title={h.subject}>
                      {shortSubject(h.subject)}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </div>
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
  initial: { suspensions: Suspension[]; closures: Closure[] } | null;
  loadError: string | null;
  initialLimits: Limits | null;
  limitsError: string | null;
}) {
  const [data, setData] = useState(initial);
  const [asking, setAsking] = useState<Suspension | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reinstate = async () => {
    if (!asking) return;
    setError(null);
    const r = await reinstateGuest(asking.id);
    if (!r.ok) return setError(r.error);
    const next = await listSecurity();
    if (next.ok) setData(next);
    setAsking(null);
  };

  return (
    <>
      <LimitsCard initial={initialLimits} loadError={limitsError} />

      <SectionCard
        icon={<UserMinusIcon aria-hidden />}
        title="Suspended guests"
        subtitle="The strictest limit: a suspended guest keeps their credits but can't use the app until reinstated here."
      >
        {loadError ? <Notice className="mt-4">{`Couldn't load the suspended guests: ${loadError}`}</Notice> : null}
        <div className="mt-4">
          {!data || data.suspensions.length === 0 ? (
            <EmptyState>{data ? "Nobody has been suspended." : "Couldn't load the list. Reload the page."}</EmptyState>
          ) : (
            <Table className="min-w-[640px]">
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
                    <Td className="whitespace-nowrap">{formatShortDate(s.suspended_at)}</Td>
                    <Td numeric>
                      {s.reinstated_at ? (
                        <Chip tone="neutral">Reinstated {formatShortDate(s.reinstated_at)}</Chip>
                      ) : (
                        <Button
                          tone="secondary"
                          size="sm"
                          onClick={() => {
                            setError(null);
                            setAsking(s);
                          }}
                        >
                          Reinstate
                        </Button>
                      )}
                    </Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          )}
        </div>
      </SectionCard>

      {data && data.closures.length > 0 ? (
        <SectionCard icon={<ClockCounterClockwiseIcon aria-hidden />} title="Closed tickets" subtitle="The last 50 closed tickets.">
          <div className="mt-4">
            <Table className="min-w-[480px]">
              <THead>
                <Tr>
                  <Th>Guest</Th>
                  <Th>Restaurant</Th>
                  <Th>Closed</Th>
                </Tr>
              </THead>
              <TBody>
                {data.closures.map((c) => (
                  <Tr key={c.id}>
                    <Td className="font-semibold">{c.guest}</Td>
                    <Td>{c.place ?? "—"}</Td>
                    <Td className="whitespace-nowrap">{formatShortDate(c.created_at)}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        </SectionCard>
      ) : null}

      <ConfirmDialog
        open={asking !== null}
        error={error}
        title="Reinstate this guest?"
        body={asking ? <p className="text-sm">{asking.guest} can use Mesita again, and their closed tickets count from zero.</p> : null}
        confirmLabel="Reinstate"
        onConfirm={reinstate}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
