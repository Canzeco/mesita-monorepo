// Credit lines › a line's details (split from CreditLinesClient.tsx,
// MESITA-7024): the risk signals, then the earlier lines (a request) or the
// decisions (a decided line), then the questionnaire answers. Read only.

import { Chip, TBody, THead, Table, Td, Th, Tr } from "@/components/admin-ui";
import { formatDateTime, formatShortDate, money } from "@/lib/format";
import type { AdminCreditLine } from "./actions";
import { ageDays, answersOf, decisionLog, earlierLines, logText, pct } from "./credit-lines-model";


const group = (title: string, children: React.ReactNode) => (
  <div className="border-border mt-4 border-t pt-3 text-sm">
    <div className="type-eyebrow text-muted-foreground">{title}</div>
    {children}
  </div>
);

// Read only: nothing here edits an answer, and the table refuses an edit
// anyway (trigger place_credit_lines_guard).
const answers = (l: AdminCreditLine) => {
  const list = answersOf(l.questionnaire, l.currency);
  return group(
    "Questionnaire answers",
    list ? (
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {list.map((a) => (
          <div key={a.key} className="min-w-0">
            <dt className="text-muted-foreground">{a.label}</dt>
            <dd className="break-words">{a.answer}</dd>
          </div>
        ))}
      </dl>
    ) : (
      <p className="text-muted-foreground mt-1">No answers</p>
    ),
  );
};

const decisions = (l: AdminCreditLine) => {
  const log = decisionLog(l);
  if (log.length === 0) return null;
  return group(
    "Decisions",
    <ul className="mt-2 flex flex-col gap-2">
      {log.map((e) => (
        <li key={e.word} className="min-w-0">
          <div className="break-words">{logText(e)}</div>
          {e.note ? <div className="text-muted-foreground break-words">{e.note}</div> : null}
        </li>
      ))}
    </ul>,
  );
};

// What Pato decides a new request with: each line the place already had,
// and what it holds now (place_credit_line_chain, per live line), then
// what no live line holds (MESITA-5906): the Used column plus that row is
// the place's outstanding. A granted or carried-over line has no US$ size.
const earlier = (l: AdminCreditLine, lines: AdminCreditLine[]) => {
  const list = earlierLines(lines, l);
  const size = (x: AdminCreditLine) => (x.usd_cents === null ? "—" : money(x.usd_cents, "USD"));
  const unlined = l.unlined_cents ?? 0;
  const unlinedText = "Held by no live line (an ended line's balance)";
  const state = (x: AdminCreditLine) =>
    x.ended_at ? <Chip>{`Ended ${formatShortDate(x.ended_at)}`}</Chip> : <Chip tone="success">Live</Chip>;
  return group(
    "Earlier lines",
    list.length === 0 ? (
      <p className="text-muted-foreground mt-1">First request</p>
    ) : (
      <>
        <ul className="divide-border mt-2 flex flex-col divide-y md:hidden">
          {list.map((x) => (
            <li key={x.id} className="flex flex-col gap-1 py-2">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold tabular-nums">{x.usd_cents === null ? money(x.local_cents, x.currency) : `${size(x)} · ${money(x.local_cents, x.currency)}`}</span>
                {state(x)}
              </div>
              <div className="text-muted-foreground">{x.decided_at ? `Approved ${formatDateTime(x.decided_at)}` : "Approved"}</div>
              <div className="text-muted-foreground tabular-nums">{`Used ${money(x.used_cents ?? null, x.currency)} · Remaining ${money(x.remaining_cents ?? null, x.currency)}`}</div>
            </li>
          ))}
          {unlined > 0 ? (
            <li className="flex justify-between gap-3 py-2">
              <span className="text-muted-foreground">{unlinedText}</span>
              <span className="tabular-nums">{money(unlined, l.place_currency)}</span>
            </li>
          ) : null}
        </ul>
        <div className="mt-2 hidden md:block">
          <Table className="min-w-[640px]">
            <THead>
              <Tr>
                <Th numeric>Size</Th>
                <Th numeric>Local limit</Th>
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
                  <Td className="text-muted-foreground" colSpan={3}>{unlinedText}</Td>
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

// The risk signals, then the earlier lines (a request) or the decisions (a
// decided line), then the answers.
export const detailsBody = (l: AdminCreditLine, lines: AdminCreditLine[]) => {
  const signals: [string, string][] = [
    ["Account age", ageDays(l.place_created_at)],
    ["Voucher sales, 30 days", money(l.sales_30d_cents, l.place_currency)],
    ["Outstanding / limit", `${money(l.outstanding_cents, l.place_currency)} / ${money(l.limit_cents, l.place_currency)}`],
    ["Refunds · disputes, 90 days", `${l.refunds_90d} · ${l.disputes_90d}`],
    ["Fee disclosed", `${pct(l.fee_min_bps)}–${pct(l.fee_max_bps)}, ${pct(l.fee_bps)} at signing`],
    ["Terms", l.terms_version],
    ["Signed by", l.signed_by_email ?? "—"],
  ];
  return (
    <>
      <div className="type-eyebrow text-muted-foreground">Risk</div>
      <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        {signals.map(([k, v]) => (
          <div key={k} className="min-w-0">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="break-words tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {guarantors(l)}
      {l.status === "pending" ? earlier(l, lines) : decisions(l)}
      {answers(l)}
    </>
  );
};

// Who answers for the account with the company (MESITA-7125): shown only once
// a Credit Account text asked for one.
const guarantors = (l: AdminCreditLine) =>
  l.guarantors?.length
    ? group(
        "Guarantor",
        <ul className="divide-border mt-2 flex flex-col divide-y">
          {l.guarantors.map((g) => {
            const facts: [string, string | null][] =
              g.state === "signed"
                ? [["Legal name", g.legal_name], ["Signed", g.signed_at && formatDateTime(g.signed_at)], ["Phone, verified", g.phone], ["Email", g.email], ["Terms", g.terms_version], ["Mesita account", g.consumer_id], ["IP", g.ip], ["Device", g.user_agent], ["Text SHA-256", g.text_sha256]]
                : [["Link made", formatDateTime(g.invited_at)], ["Made by", g.invited_by_name]];
            return (
              <li key={g.id} className="py-3 first:pt-0">
                <div className="flex flex-wrap gap-2">
                  {g.state === "signed" ? <Chip tone="success">Signed</Chip> : <Chip tone="warning">Waiting</Chip>}
                  {g.live ? null : <Chip>Former</Chip>}
                </div>
                <dl className="mt-2 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
                  {facts.map(([k, v]) => (
                    <div key={k} className="min-w-0">
                      <dt className="text-muted-foreground">{k}</dt>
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

export const meta = (pairs: [string, React.ReactNode][]) => (
  <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
    {pairs.map(([k, v]) => (
      <div key={k} className="min-w-0">
        <dt className="type-label text-muted-foreground">{k}</dt>
        <dd className="break-words tabular-nums">{v}</dd>
      </div>
    ))}
  </dl>
);
