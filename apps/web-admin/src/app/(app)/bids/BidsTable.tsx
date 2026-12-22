"use client";

// Activity › Bids (MESITA-7662): one row a bid, newest first. Open shows,
// under the row, each place the bid went to with its answer, and the money
// of the one that won. Every number is the server's; nothing here adds,
// subtracts or works out a fee. Nothing here changes a bid.

import { Fragment, useState, useTransition } from "react";
import { GavelIcon } from "@phosphor-icons/react";
import { Button, Chip, type ChipTone, CopyIdButton, EmptyState, Notice, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { formatCountOf, formatDateTime, money } from "@/lib/format";
import { listBids, type AdminBid, type AdminBidPlace, type BidAnswer, type BidFilter, type BidPage, type BidRules, type BidState } from "./actions";

const COLUMN_COUNT = 10;

const SIZE_NAME = { small: "Small Bid", big: "Big Bid" } as const;

const STATE: Record<BidState, { label: string; tone: ChipTone; dot?: boolean }> = {
  waiting: { label: "Waiting", tone: "warning", dot: true },
  accepting: { label: "Accepting", tone: "warning", dot: true },
  accepted: { label: "Accepted", tone: "success" },
  ended: { label: "Ended", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  failed: { label: "Failed", tone: "danger" },
};

const ANSWER: Record<BidAnswer, { label: string; tone: ChipTone }> = {
  accepted: { label: "Accepted", tone: "success" },
  not_now: { label: "Not now", tone: "neutral" },
  card_declined: { label: "Card declined", tone: "danger" },
  no_answer: { label: "No answer", tone: "neutral" },
  waiting: { label: "Waiting", tone: "warning" },
};

const EMPTY: Record<BidFilter, string> = {
  all: "No bids yet.",
  waiting: "No bid is waiting.",
  accepted: "No accepted bids yet.",
  ended: "No ended bids yet.",
  cancelled: "No cancelled bids yet.",
};

/** Seconds as a clock: 130 → "2:10". */
function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** Time to accept, the life of a bid that ended, or what is left of one waiting. */
function took(b: AdminBid): string {
  if (b.state === "waiting") return `${clock(b.seconds_left)} left`;
  return b.seconds === null ? "—" : clock(b.seconds);
}

function hours(sec: number): string {
  const h = sec / 3600;
  return `${h} ${h === 1 ? "hour" : "hours"}`;
}

function Line({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div className="border-ds-separator flex items-baseline justify-between gap-ds-lg border-b py-ds-sm last:border-b-0">
      <dt className="text-ds-muted text-ds-subhead">
        {label}
        {note ? <span className="block text-ds-caption-1">{note}</span> : null}
      </dt>
      <dd className="text-ds-subhead text-right font-semibold tabular-nums [overflow-wrap:anywhere]">{value}</dd>
    </div>
  );
}

function PlaceLine({ place }: { place: AdminBidPlace }) {
  const a = ANSWER[place.answer] ?? ANSWER.no_answer;
  return (
    <Line
      label={place.name}
      note={place.answered_at ? formatDateTime(place.answered_at) : undefined}
      value={
        <span className="inline-flex items-center gap-ds-sm">
          {place.seconds !== null ? <span className="text-ds-muted font-normal">{clock(place.seconds)}</span> : null}
          <Chip tone={a.tone}>{a.label}</Chip>
        </span>
      }
    />
  );
}

/** What Open shows: where the bid went, then the money. */
function BidDetail({ bid, rules }: { bid: AdminBid; rules: BidRules | null }) {
  const c = bid.currency;
  return (
    <div className="grid gap-ds-2xl md:grid-cols-2">
      <section>
        <h3 className="text-ds-subhead font-semibold">{`Sent to ${formatCountOf(bid.places_count, "place", "places")}`}</h3>
        <dl>
          {bid.places.map((p) => (
            <PlaceLine key={p.place_id} place={p} />
          ))}
        </dl>
      </section>
      <section>
        <h3 className="text-ds-subhead font-semibold">Money</h3>
        {bid.state === "accepted" ? (
          <dl>
            <Line label="Guest paid" value={money(bid.amount_cents, c)} />
            <Line label={`${bid.accepted_by ?? "The place"} owes in food`} value={money(bid.credit_cents, c)} />
            <Line
              label={rules ? `Mesita fee, ${rules.fee_bps / 100}%` : "Mesita fee"}
              value={money(bid.fee_cents, c)}
              note={bid.fee_cents !== null && !bid.fee_collected ? "Not collected: the charge did not carry it" : undefined}
            />
            <Line
              label="Bonus released"
              value={bid.bonus_available_at ? formatDateTime(bid.bonus_available_at) : "—"}
              note={rules ? `${hours(rules.bonus_after_sec)} after the place accepted` : undefined}
            />
            <Line
              label="Stripe payment"
              value={
                bid.payment_intent ? (
                  <span className="inline-flex items-center gap-ds-sm">
                    <span className="font-mono font-normal">{bid.payment_intent}</span>
                    <CopyIdButton id={bid.payment_intent} />
                  </span>
                ) : (
                  "—"
                )
              }
            />
          </dl>
        ) : (
          <p className="text-ds-muted text-ds-subhead py-ds-sm">
            {`A bid of ${money(bid.amount_cents, c)}. ${bid.state === "waiting" || bid.state === "accepting" ? "Nothing is charged until a place accepts." : "Nothing was charged."}`}
          </p>
        )}
      </section>
    </div>
  );
}

export function BidsTable({ filter, initial }: { filter: BidFilter; initial: BidPage }) {
  const [page, setPage] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();

  const older = () =>
    startLoading(async () => {
      const r = await listBids(filter, page.next);
      setError(r.ok ? null : r.error);
      if (!r.ok) return;
      const seen = new Set(page.bids.map((b) => b.id));
      setPage({ ...r.page, bids: [...page.bids, ...r.page.bids.filter((b) => !seen.has(b.id))] });
    });

  return (
    <SectionCard icon={<GavelIcon aria-hidden />} title="Bids">
      <div className="flex flex-col gap-ds-lg">
        {page.bids.length === 0 ? (
          <EmptyState>{EMPTY[filter]}</EmptyState>
        ) : (
          <Table>
            <THead>
              <Tr>
                <Th>Sent</Th>
                <Th>Guest</Th>
                <Th>Size</Th>
                <Th numeric>Bonus</Th>
                <Th numeric>Places</Th>
                <Th>State</Th>
                <Th>Accepted by</Th>
                <Th numeric>In</Th>
                <Th numeric>Mesita fee</Th>
                <Th>Bid</Th>
              </Tr>
            </THead>
            <TBody>
              {page.bids.map((b) => {
                const open = openId === b.id;
                const state = STATE[b.state] ?? STATE.ended;
                return (
                  <Fragment key={b.id}>
                    <Tr>
                      <Td className="text-ds-muted whitespace-nowrap tabular-nums">{formatDateTime(b.created_at)}</Td>
                      <Td className="whitespace-nowrap">{b.guest}</Td>
                      <Td className="whitespace-nowrap">{b.size ? SIZE_NAME[b.size] : money(b.amount_cents, b.currency)}</Td>
                      <Td numeric className="whitespace-nowrap">{`+${b.bonus_bps / 100}%`}</Td>
                      <Td numeric>{b.places_count}</Td>
                      <Td className="whitespace-nowrap">
                        <Chip tone={state.tone} dot={state.dot}>
                          {state.label}
                        </Chip>
                      </Td>
                      <Td className="min-w-36 [overflow-wrap:anywhere]">{b.accepted_by ?? "—"}</Td>
                      <Td numeric className="whitespace-nowrap">{took(b)}</Td>
                      <Td numeric className="whitespace-nowrap">
                        {b.fee_cents === null ? (
                          "—"
                        ) : (
                          <span className="inline-flex items-center gap-ds-sm">
                            {money(b.fee_cents, b.currency)}
                            {b.fee_collected ? null : <Chip tone="warning">Not collected</Chip>}
                          </span>
                        )}
                      </Td>
                      <Td className="whitespace-nowrap">
                        <Button tone="secondary" size="sm" aria-expanded={open} onClick={() => setOpenId(open ? null : b.id)}>
                          {open ? "Close" : "Open"}
                        </Button>
                      </Td>
                    </Tr>
                    {open ? (
                      <Tr>
                        <Td colSpan={COLUMN_COUNT} className="bg-ds-fill">
                          <BidDetail bid={b} rules={page.rules} />
                        </Td>
                      </Tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </TBody>
          </Table>
        )}
        {error ? <Notice tone="error">{`Couldn't load older bids: ${error}. Press Older to try again.`}</Notice> : null}
        {page.next ? (
          <div>
            <Button tone="secondary" onClick={older} pending={loading}>
              Older
            </Button>
          </div>
        ) : null}
      </div>
    </SectionCard>
  );
}
