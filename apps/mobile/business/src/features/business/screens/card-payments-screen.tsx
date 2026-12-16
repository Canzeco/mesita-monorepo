import { GuestAvatar, MethodBadges } from "@/components/badges";
import { DetailSheet } from "@/components/detail-sheet";

import { cents, linkLabel, money, paymentCents, rowStatus, shortId, when, type MonitorRow } from "../monitor/model";
import { useMonitorList } from "../monitor/monitor-list";
import { MonitorCard, MonitorEmpty, MonitorPage } from "../monitor/monitor-page";
import { guestLine, PhoneRows, RowFace, type PhoneRow } from "../monitor/phone-rows";
import { accountLines, accountRowLine } from "../monitor/row-account";

const statusOf = (r: MonitorRow) => (r.payload.status === "paid" ? "Paid" : rowStatus("payments", r));
const visitsOf = (r: MonitorRow) => r.links.filter((l) => l.kind === "visit").map(linkLabel).join(" ") || "—";

/** MONITOR › CARD PAYMENTS (web money/page.tsx): the Stripe card charges,
 *  reached by links, not in the menu; no analytics. */
export function CardPaymentsScreen({ placeId, id, customer }: { placeId: string; id?: string; customer?: string }) {
  const m = useMonitorList(placeId, "payments", { id, customer });
  const { lng, first, rows, open, timezone } = m;
  return (
    <MonitorPage tab="card-payments" {...m.pageProps}>
      {first ? (
        <MonitorCard>
          {m.head}
          {m.banner}
          {rows.length === 0 ? <MonitorEmpty text={m.emptyText} /> : <PhoneRows rows={rows} describe={(r) => paymentRow(r, timezone, lng, m.accounts)} fresh={(r) => m.fresh.has(r.id)} onOpen={m.openRow} />}
          {m.foot}
        </MonitorCard>
      ) : null}
      {open ? (
        <DetailSheet
          open
          onClose={m.close}
          face={<GuestAvatar photo={open.customer ? (open.face?.avatar_url ?? null) : null} instagram={open.customer ? (open.face?.instagram ?? false) : false} size={40} />}
          title={open.guest ?? "Deleted guest"}
          badge={<MethodBadges card={cents(open, "card_cents") > 0} cash={cents(open, "outside_cents") > 0} credit={cents(open, "credit_cents") > 0} />}
          sub={when(open.at, timezone, lng)}
          figure={money(paymentCents(open), open.currency)}
          lines={[
            { label: "Amount", value: money(paymentCents(open), open.currency) },
            { label: "Status", value: statusOf(open) },
            { label: "Visit", value: visitsOf(open) },
            ...accountLines(open.account),
          ]}
          actions={m.actions(open)}
          id={shortId(open.id)}
        />
      ) : null}
    </MonitorPage>
  );
}

/** One card payment as the web's phone row (MESITA-6550/6551): "#code ·
 *  when" under the name, the amount and its status word on the right (a
 *  card payment is not a ticket: no box), then Visit and ID. */
function paymentRow(r: MonitorRow, timezone: string, lng: string, accounts: number | undefined): PhoneRow {
  return {
    key: r.id,
    face: <RowFace face={r.face} customer={r.customer} />,
    name: r.guest ?? "Deleted guest",
    quiet: !r.customer,
    sub: guestLine(r.customer, when(r.at, timezone, lng)),
    main: money(paymentCents(r), r.currency),
    status: { label: statusOf(r), tone: null },
    lines: [
      { label: "Visit", value: visitsOf(r) },
      ...accountRowLine(r, accounts),
      { label: "ID", value: shortId(r.id), mono: true },
    ],
  };
}
