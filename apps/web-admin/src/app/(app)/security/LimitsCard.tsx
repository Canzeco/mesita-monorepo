"use client";

// Settings › Etcetera › the Limits card (one row per limit: its number, switch and
// hits) and the Recent hits card under it.

import { useState } from "react";
import { GaugeIcon, ProhibitIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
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
import { formatDateTime } from "@/lib/format";
import { listLimits, setLimit, type AdminLimit } from "./actions";
import {
  count,
  shortSubject,
  STACK_CLASS,
  STACK_ROW_CLASS,
  windowLabel,
  type Limits,
} from "./security-format";

export function LimitsCard({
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
                              : `Counted per ${l.window ?? windowLabel(l.window_seconds)}`}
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
                                : `per ${l.window ?? windowLabel(l.window_seconds)}`}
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
