"use client";

// Settings › Limits (MESITA-5756; Genesis M3, point 24: "manual limits on
// specific actions in the app, to prevent abuse. Keep suspension as the
// strictest limit"). Every limit comes from admin-limits-list with its number,
// window, switch and hits; one number or switch saves through admin-limit-set
// against the version the page read, and a 409 asks for a reload. Under the
// limits, the latest hits (as many as the server says). Suspension stays as the strictest limit, with
// Reinstate (MESITA-4899). Closed tickets show only while there are some: no
// waiter code closes a ticket (MESITA-5464).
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
import { UserMinusIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  ConfirmDialog,
  EmptyState,
  Notice,
  SectionCard,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@/components/admin-ui";
import { formatShortDate } from "@/lib/format";
import { listSecurity, reinstateGuest, type Closure, type Suspension } from "./actions";
import { ClosuresCard } from "./ClosuresCard";
import { LimitsCard } from "./LimitsCard";
import { count, STACK_CLASS, STACK_ROW_CLASS, type Limits } from "./security-format";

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
