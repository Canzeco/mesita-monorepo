"use client";

// The list on Revisions › Reports: every report, newest first, and nothing to
// press (Pato, 2026-12-18, MESITA-7449: "there is no open or resolved … just
// mention [it] as logs in a list"). A line says what happened and who said it;
// a consumer reported by a place and one reported by another consumer read the
// same, "Consumer reported by …".

import { useState } from "react";
import { FlagIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  CopyIdButton,
  EmptyState,
  FOCUS_RING_CLASS,
  Notice,
  SectionCard,
  TOUCH_TARGET_CLASS,
} from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";
import { formatDateTime, humanizeCode } from "@/lib/format";
import { listReports, type Report, type ReportCategory, type ReportPerson, type ReportsPage } from "./actions";

const LABEL: Record<ReportCategory, string> = {
  place_closed: "Place closed, reported by",
  place_problem: "Place problem, reported by",
  credits_not_accepted: "Credits not accepted, reported by",
  guest_reported_by_business: "Consumer reported by",
  person_reported: "Consumer reported by",
  feedback: "Feedback from",
};

const LINK_CLASS = `w-fit rounded-sm font-semibold underline underline-offset-4 ${TOUCH_TARGET_CLASS} ${FOCUS_RING_CLASS}`;

const personName = (p: ReportPerson) => [p.name ?? "Consumer", p.code ? `#${p.code}` : null, p.deleted ? "closed account" : null].filter(Boolean).join(" · ");

/** Who sent it: a consumer, or the place and who wrote for it. */
const senderName = (r: Report) =>
  r.guest
    ? personName(r.guest)
    : r.sender === "business"
      ? [r.place?.name ?? "a place", r.member_email ? `(${r.member_email})` : null].filter(Boolean).join(" ")
      : "a consumer";

function WhatsApp({ person }: { person: ReportPerson | null }) {
  if (!person?.phone) return null;
  return (
    <a href={`https://wa.me/${person.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className={LINK_CLASS}>
      {`WhatsApp ${person.phone}`}
    </a>
  );
}

function Row({ r }: { r: Report }) {
  return (
    <li className="flex min-w-0 flex-col gap-1.5 py-4 text-sm first:pt-0 last:pb-0" data-admin-report={r.category}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold break-words">{`${LABEL[r.category] ?? `${humanizeCode(r.category)}, reported by`} ${senderName(r)}`}</span>
          <WhatsApp person={r.guest} />
        </span>
        <span className="text-muted-foreground shrink-0 tabular-nums">{formatDateTime(r.created_at)}</span>
      </div>
      {r.reported ? (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="break-words">{`Consumer: ${personName(r.reported)}`}</span>
          <WhatsApp person={r.reported} />
        </span>
      ) : null}
      {r.place ? (
        <PlaceDoor href={businessPlaceHref(r.place.id, "admin")} className={`w-fit rounded-sm break-words underline underline-offset-4 ${FOCUS_RING_CLASS}`}>
          {r.place.name ?? "Unnamed place"}
        </PlaceDoor>
      ) : null}
      {r.reason ? <Chip className="w-fit">{humanizeCode(r.reason)}</Chip> : null}
      {r.note ? <p className="border-border border-l-2 pl-3 break-words whitespace-pre-line">{r.note}</p> : null}
      {r.ticket_type && r.ticket_id ? (
        <span className="text-muted-foreground flex flex-wrap items-center gap-x-2">
          {r.place && (r.ticket_type === "visit" || r.ticket_type === "voucher") ? (
            <a href={`${businessPlaceHref(r.place.id, r.ticket_type === "visit" ? "visits" : "vouchers")}?id=${r.ticket_id}`} className={LINK_CLASS}>
              {`Open the ${r.ticket_type}`}
            </a>
          ) : (
            humanizeCode(r.ticket_type)
          )}
          <CopyIdButton id={r.ticket_id} />
        </span>
      ) : null}
    </li>
  );
}

export function ReportsClient({ initial }: { initial: ({ ok: true } & ReportsPage) | { ok: false; error: string } }) {
  const [page, setPage] = useState<ReportsPage | null>(initial.ok ? initial : null);
  const [error, setError] = useState(initial.ok ? null : initial.error);
  const [busy, setBusy] = useState(false);

  /** The next page, or the first one again after a read that failed. */
  const load = async () => {
    setBusy(true);
    const res = await listReports(page?.next ?? null).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    setBusy(false);
    setError(res.ok ? null : res.error);
    if (res.ok) setPage({ reports: [...(page?.reports ?? []), ...res.reports], next: res.next });
  };

  return (
    <SectionCard icon={<FlagIcon aria-hidden />} title="All reports">
      <div className="flex flex-col gap-4" aria-busy={busy}>
        {page && page.reports.length === 0 ? <EmptyState>No reports.</EmptyState> : null}
        {page && page.reports.length > 0 ? (
          <ul className="divide-border flex flex-col divide-y">
            {page.reports.map((r) => (
              <Row key={r.id} r={r} />
            ))}
          </ul>
        ) : null}
        {error ? <Notice>{`Couldn't load the reports: ${error}`}</Notice> : null}
        {error || page?.next ? (
          <Button tone="secondary" size="sm" className="self-start" disabled={busy} onClick={() => void load()}>
            {error ? "Try again" : "Older"}
          </Button>
        ) : null}
      </div>
    </SectionCard>
  );
}
