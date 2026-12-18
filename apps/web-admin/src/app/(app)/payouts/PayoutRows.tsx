// The rows of Payouts (PayoutsClient.tsx draws the page): a row on a phone,
// a table from sm, grouped under each ended Commerce account, and the card
// that tells what the last press of Pay came to.

import { Receipt } from "lucide-react";
import { Fragment } from "react";
import { Button, Chip, Checkbox, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { formatShortDate, money } from "@/lib/format";
import type { PayoutItem } from "./actions";
import type { RowOutcome } from "./press";
import { outcomeWords, rowNote } from "./words";

export type Act = {
  /** Why Pay is off, or null. */
  closed: string | null;
  pay: (rows: PayoutItem[]) => void;
  cancel: (row: PayoutItem) => void;
};

const Who = ({ r }: { r: PayoutItem }) => (
  <>
    <span className="font-medium break-words">{r.name}</span>
    {r.code ? <span className="text-muted-foreground type-label ml-2 whitespace-nowrap">#{r.code}</span> : null}
  </>
);

function Actions({ r, act }: { r: PayoutItem; act: Act }) {
  if (r.can.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-2 sm:flex-nowrap sm:justify-end">
      {r.can.includes("cancel") ? (
        <Button tone="danger-ghost" size="sm" disabled={!!act.closed} title={act.closed ?? undefined} onClick={() => act.cancel(r)} aria-label={`Cancel the payment to ${r.name}`}>
          Cancel
        </Button>
      ) : null}
      {r.can.includes("pay") ? (
        <Button
          tone={r.stands === "ready" ? "primary" : "secondary"}
          size="sm"
          disabled={!!act.closed}
          title={act.closed ?? undefined}
          onClick={() => act.pay([r])}
          aria-label={`${r.stands === "ready" ? "Pay" : "Try again to pay"} ${r.name}`}
        >
          {r.stands === "ready" ? "Pay" : "Try again"}
        </Button>
      ) : null}
    </span>
  );
}

/** The rows under each ended Commerce account. */
function groupsOf(rows: PayoutItem[]): { key: string; title: string | null; rows: PayoutItem[] }[] {
  const groups = new Map<string, { key: string; title: string | null; rows: PayoutItem[] }>();
  for (const r of rows) {
    const key = r.account?.id ?? "";
    const title = r.account ? `${r.account.place_name} · account ${r.account.number} · ended ${formatShortDate(r.account.ended_at)}` : null;
    const group = groups.get(key) ?? { key, title, rows: [] };
    group.rows.push(r);
    groups.set(key, group);
  }
  return [...groups.values()];
}

export function Rows({ rows, act, picked, onPick }: { rows: PayoutItem[]; act: Act; picked?: Set<string>; onPick?: (keys: string[], on: boolean) => void }) {
  const groups = groupsOf(rows);
  const note = rows.some((r) => rowNote(r) !== "");
  const pick = picked && onPick;
  const off = !!act.closed;
  const all = !!pick && rows.every((r) => picked.has(r.key));
  const check = (r: PayoutItem) =>
    pick ? <Checkbox label={`Select ${r.name}, ${money(r.amount_cents, r.currency)}`} checked={picked.has(r.key)} disabled={off} onCheckedChange={(on) => onPick([r.key], on)} /> : null;
  return (
    <>
      {/* Below sm: one stacked row each, so nothing scrolls sideways. */}
      <div className="flex flex-col gap-4 sm:hidden">
        {groups.map((g) => (
          <div key={g.key}>
            {g.title ? <p className="text-muted-foreground type-label mb-1">{g.title}</p> : null}
            <ul className="flex flex-col">
              {g.rows.map((r) => (
                <li key={r.key} className="border-border flex items-start gap-3 border-t py-3 first:border-t-0">
                  {check(r)}
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-start justify-between gap-3 text-sm">
                      <span className="min-w-0">
                        <Who r={r} />
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums">{money(r.amount_cents, r.currency)}</span>
                    </div>
                    {rowNote(r) ? <p className="text-muted-foreground text-sm">{rowNote(r)}</p> : null}
                    <Actions r={r} act={act} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="hidden sm:block">
        <Table>
          <THead>
            <Tr>
              {pick ? (
                <Th className="w-10">
                  <Checkbox label="Select everyone" checked={all} disabled={off} onCheckedChange={(on) => onPick(rows.map((r) => r.key), on)} />
                </Th>
              ) : null}
              <Th className="w-1/3">Person</Th>
              <Th numeric className="w-40">
                Amount
              </Th>
              <Th>{note ? "Details" : null}</Th>
              <Th className="w-48">
                <span className="sr-only">Actions</span>
              </Th>
            </Tr>
          </THead>
          <TBody>
            {groups.map((g) => (
              <Fragment key={g.key}>
                {g.title ? (
                  <Tr>
                    <Td colSpan={5} className="text-muted-foreground type-label">
                      {g.title}
                    </Td>
                  </Tr>
                ) : null}
                {g.rows.map((r) => (
                  <Tr key={r.key}>
                    {pick ? <Td>{check(r)}</Td> : null}
                    <Td className="whitespace-normal">
                      <Who r={r} />
                    </Td>
                    <Td numeric className="font-semibold">
                      {money(r.amount_cents, r.currency)}
                    </Td>
                    <Td className="text-muted-foreground whitespace-normal">{rowNote(r)}</Td>
                    <Td>
                      <Actions r={r} act={act} />
                    </Td>
                  </Tr>
                ))}
              </Fragment>
            ))}
          </TBody>
        </Table>
      </div>
    </>
  );
}

/** What the last press came to, row by row. */
export function LastPress({ outcomes, onClose }: { outcomes: RowOutcome[]; onClose: () => void }) {
  const sent = outcomes.filter((o) => o.result.ok).length;
  const not = outcomes.length - sent;
  return (
    <SectionCard
      icon={<Receipt />}
      title="Your last payment"
      subtitle={[sent ? `${sent} sent` : null, not ? `${not} not confirmed or not sent` : null].filter(Boolean).join(" · ")}
      right={
        <Button tone="secondary" size="sm" onClick={onClose}>
          Close
        </Button>
      }
    >
      <ul className="flex flex-col" aria-live="polite">
        {outcomes.map((o) => (
          <li key={o.row.key} className="border-border flex flex-wrap items-center gap-x-3 gap-y-1 border-t py-2.5 text-sm first:border-t-0">
            <span className="min-w-0">
              <Who r={o.row} />
            </span>
            <span className="font-semibold tabular-nums">{money(o.result.ok ? (o.result.amount_cents ?? o.row.amount_cents) : o.row.amount_cents, o.row.currency)}</span>
            {o.result.ok ? <Chip tone="success">Sent</Chip> : <span className="text-destructive basis-full sm:basis-auto">{outcomeWords(o)}</span>}
          </li>
        ))}
      </ul>
    </SectionCard>
  );
}
