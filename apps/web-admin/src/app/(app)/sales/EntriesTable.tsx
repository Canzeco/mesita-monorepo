"use client";

// Every Stripe entry, one row each, newest first (Pato, 2026-12-18,
// MESITA-7452: "kinda like an excel of my stripe entries"). No totals, no
// filters, no search: Stripe has those, one button away.

import { useState, useTransition } from "react";
import { CurrencyDollarIcon } from "@phosphor-icons/react";
import { Button, Chip, EmptyState, Notice, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { formatDateTime, humanizeCode, money } from "@/lib/format";
import { listStripeEntries, type StripeEntryPage } from "./actions";

/** An account that answered late brings older rows: each lands on its date. */
function merge(a: StripeEntryPage["rows"], b: StripeEntryPage["rows"]) {
  const seen = new Set(a.map((r) => r.id));
  return [...a, ...b.filter((r) => !seen.has(r.id))].sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
}

export function EntriesTable({ initial }: { initial: StripeEntryPage }) {
  const [page, setPage] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  const more = () =>
    startLoading(async () => {
      const r = await listStripeEntries(page.next);
      setError(r.ok ? null : r.error);
      if (r.ok) setPage({ ...r.page, rows: merge(page.rows, r.page.rows), unavailable: [...new Set([...page.unavailable, ...r.page.unavailable])] });
    });

  return (
    <SectionCard
      icon={<CurrencyDollarIcon aria-hidden />}
      title="Entries"
      right={
        <Button href={page.connect_url} size="sm">
          Open Stripe
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {page.incomplete.length > 0 ? (
          <Notice tone="warning">{`Stripe did not answer for ${page.incomplete.join(", ")}. Press Show more to ask again.`}</Notice>
        ) : null}
        {page.unavailable.length > 0 ? <Notice tone="warning">{`Stripe does not let Mesita read ${page.unavailable.join(", ")}.`}</Notice> : null}
        {page.rows.length === 0 ? (
          <EmptyState>No entry in Stripe yet.</EmptyState>
        ) : (
          <Table>
            <THead>
              <Tr>
                <Th>Date</Th>
                <Th>Type</Th>
                <Th>Description</Th>
                <Th>Account</Th>
                <Th numeric>Amount</Th>
                <Th numeric>Fee</Th>
                <Th numeric>Net</Th>
                <Th>Currency</Th>
                <Th>Status</Th>
                <Th>Stripe</Th>
              </Tr>
            </THead>
            <TBody>
              {page.rows.map((r) => (
                <Tr key={r.id}>
                  <Td className="whitespace-nowrap tabular-nums">{formatDateTime(r.at)}</Td>
                  <Td className="whitespace-nowrap">{r.type}</Td>
                  <Td className="text-muted-foreground min-w-48 [overflow-wrap:anywhere]">{r.description ?? "—"}</Td>
                  <Td className="min-w-36">{r.account}</Td>
                  <Td numeric className="whitespace-nowrap">{money(r.amount_cents, r.currency)}</Td>
                  <Td numeric className="whitespace-nowrap">{money(r.fee_cents, r.currency)}</Td>
                  <Td numeric className="whitespace-nowrap">{money(r.net_cents, r.currency)}</Td>
                  <Td>{r.currency}</Td>
                  <Td className="whitespace-nowrap">
                    {humanizeCode(r.status)} {r.test ? <Chip tone="warning">Test</Chip> : null}
                  </Td>
                  <Td>
                    <Button href={r.url} tone="secondary" size="sm">
                      Open
                    </Button>
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        {error ? <Notice tone="error">{`${error}. Press Show more to try again.`}</Notice> : null}
        {page.next ? (
          <div>
            <Button tone="secondary" onClick={more} pending={loading}>
              Show more
            </Button>
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
