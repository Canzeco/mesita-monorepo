// Approvals › a request's details (MESITA-7024): the risk signals, then the
// limits the place got before (a request) or the decisions (a decided one).
// Read only.

import { Chip, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatDateTime, formatShortDate, money } from "@/lib/format";
import type { AdminCreditLine } from "./actions";
import { ageDays, decisionLog, earlierLines, kindOf, logText, pct, source } from "./credit-lines-model";


const group = (title: string, children: React.ReactNode) => (
  <div className="border-ds-separator mt-ds-lg border-t pt-ds-md text-ds-subhead">
    <div className="text-ds-eyebrow uppercase font-semibold text-ds-muted">{title}</div>
    {children}
  </div>
);

const decisions = (l: AdminCreditLine) => {
  const log = decisionLog(l);
  if (log.length === 0) return null;
  return group(
    "Decisions",
    <ul className="mt-ds-sm flex flex-col gap-ds-sm">
      {log.map((e) => (
        <li key={e.word} className="min-w-0">
          <div className="break-words">{logText(e)}</div>
          {e.note ? <div className="text-ds-muted break-words">{e.note}</div> : null}
        </li>
      ))}
    </ul>,
  );
};

// What Pato decides a new request with: each limit the place already got and
// what it holds now (place_credit_line_chain, per live row), then what no live
// row holds (MESITA-5906): the Used column plus that row is the place's
// outstanding. A granted or carried-over one has no US$ size.
const earlier = (l: AdminCreditLine, lines: AdminCreditLine[]) => {
  const list = earlierLines(lines, l);
  const size = (x: AdminCreditLine) => (x.usd_cents === null ? "—" : money(x.usd_cents, "USD"));
  const unlined = l.unlined_cents ?? 0;
  const unlinedText = "Held by no live limit (an ended account's balance)";
  const state = (x: AdminCreditLine) =>
    x.ended_at ? <Chip>{`Ended ${formatShortDate(x.ended_at)}`}</Chip> : <Chip tone="success">Live</Chip>;
  return group(
    "Limits before this one",
    list.length === 0 ? (
      <p className="text-ds-muted mt-ds-xs">First request</p>
    ) : (
      <>
        <ul className="divide-ds-separator mt-ds-sm flex flex-col divide-y md:hidden">
          {list.map((x) => (
            <li key={x.id} className="flex flex-col gap-ds-xs py-ds-sm">
              <div className="flex items-center justify-between gap-ds-md">
                <span className="font-semibold tabular-nums">{x.usd_cents === null ? money(x.local_cents, x.currency) : `${size(x)} · ${money(x.local_cents, x.currency)}`}</span>
                {state(x)}
              </div>
              <div className="text-ds-muted">{x.decided_at ? `Approved ${formatDateTime(x.decided_at)}` : "Approved"}</div>
              <div className="text-ds-muted tabular-nums">{`Used ${money(x.used_cents ?? null, x.currency)} · Remaining ${money(x.remaining_cents ?? null, x.currency)}`}</div>
            </li>
          ))}
          {unlined > 0 ? (
            <li className="flex justify-between gap-ds-md py-ds-sm">
              <span className="text-ds-muted">{unlinedText}</span>
              <span className="tabular-nums">{money(unlined, l.place_currency)}</span>
            </li>
          ) : null}
        </ul>
        <div className="mt-ds-sm hidden md:block">
          <Table className="min-w-[640px]">
            <THead>
              <Tr>
                <Th numeric>Size</Th>
                <Th numeric>Added</Th>
                <Th>Approved on</Th>
                <Th numeric>Used</Th>
                <Th numeric>Remaining</Th>
                <Th>State</Th>
              </Tr>
            </THead>
            <TBody>
              {list.map((x) => (
                <Tr key={x.id}>
                  <Td numeric>{size(x)}</Td>
                  <Td numeric>{money(x.local_cents, x.currency)}</Td>
                  <Td className="whitespace-nowrap">{x.decided_at ? formatDateTime(x.decided_at) : "—"}</Td>
                  <Td numeric>{money(x.used_cents ?? null, x.currency)}</Td>
                  <Td numeric>{money(x.remaining_cents ?? null, x.currency)}</Td>
                  <Td className="whitespace-nowrap">{state(x)}</Td>
                </Tr>
              ))}
              {unlined > 0 ? (
                <Tr>
                  <Td className="text-ds-muted" colSpan={3}>{unlinedText}</Td>
                  <Td numeric>{money(unlined, l.place_currency)}</Td>
                  <Td numeric>—</Td>
                  <Td>{null}</Td>
                </Tr>
              ) : null}
            </TBody>
          </Table>
        </div>
      </>
    ),
  );
};

// `sold` (MESITA-7725): the Special list's extra fact, what the place sold
// lately. A Special request carries no fee range, so that fact is left out.
export const detailsBody = (l: AdminCreditLine, lines: AdminCreditLine[], sold?: { label: string; value: string }) => {
  const special = kindOf(l) === "special";
  const signals: [string, string][] = [
    ["Account age", ageDays(l.place_created_at)],
    ["Voucher sales, 30 days", money(l.sales_30d_cents, l.place_currency)],
    ...(sold ? [[sold.label, sold.value] as [string, string]] : []),
    ["Refunds · disputes, 90 days", `${l.refunds_90d} · ${l.disputes_90d}`],
    ...(special ? [] : [["Fee range shown", `${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}, ${pct(l.fee_bps)} on the request`] as [string, string]]),
    ["Terms", l.terms_version],
    ["Requested by", l.signed_by_email ?? "—"],
    ["Rate (date)", source(l)],
  ];
  return (
    <>
      <div className="text-ds-eyebrow uppercase font-semibold text-ds-muted">Risk</div>
      <dl className="mt-ds-sm grid grid-cols-1 gap-x-ds-2xl gap-y-ds-md text-ds-subhead sm:grid-cols-3">
        {signals.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-ds-muted">{k}</dt>
            <dd className="break-words tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {guarantors(l)}
      {l.status === "pending" ? earlier(l, lines) : decisions(l)}
    </>
  );
};

// Who answers for the account with the company (MESITA-7125): shown only once
// the Commerce account terms asked for one.
const guarantors = (l: AdminCreditLine) =>
  l.guarantors?.length
    ? group(
        "Guarantor",
        <ul className="divide-ds-separator mt-ds-sm flex flex-col divide-y">
          {l.guarantors.map((g) => {
            const facts: [string, string | null][] =
              g.state === "signed"
                ? [["Legal name", g.legal_name], ["Signed", g.signed_at && formatDateTime(g.signed_at)], ["Phone, verified", g.phone], ["Email", g.email], ["Terms", g.terms_version], ["Mesita account", g.consumer_id], ["IP", g.ip], ["Device", g.user_agent], ["Text SHA-256", g.text_sha256]]
                : [["Link made", formatDateTime(g.invited_at)], ["Made by", g.invited_by_name]];
            return (
              <li key={g.id} className="py-ds-md first:pt-0">
                <div className="flex flex-wrap gap-ds-sm">
                  {g.state === "signed" ? <Chip tone="success">Signed</Chip> : <Chip tone="warning">Waiting</Chip>}
                  {g.live ? null : <Chip>Former</Chip>}
                </div>
                <dl className="mt-ds-sm grid grid-cols-1 gap-x-ds-2xl gap-y-ds-md sm:grid-cols-2 xl:grid-cols-4">
                  {facts.map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-ds-muted">{k}</dt>
                      <dd className="break-words tabular-nums">{v ?? "—"}</dd>
                    </div>
                  ))}
                </dl>
              </li>
            );
          })}
        </ul>,
      )
    : null;
