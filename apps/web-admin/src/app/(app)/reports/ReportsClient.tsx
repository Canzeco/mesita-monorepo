"use client";

// The list on Revisions › Reports (MESITA-7148): a category, Open or Resolved,
// then one row per report: what it is, who sent it and how to write to them,
// what it is about, and Resolve with a note. Counts are the server's, read
// with every list.

import { useRef, useState } from "react";
import Link from "next/link";
import { FlagIcon } from "@phosphor-icons/react";
import {
  Button,
  Chip,
  ChoicePill,
  ConfirmDialog,
  CopyIdButton,
  EmptyState,
  FOCUS_RING_CLASS,
  Notice,
  SectionCard,
  TextAreaField,
  TOUCH_TARGET_CLASS,
} from "@/components/admin-ui";
import { PlaceDoor } from "@/components/PlaceDoor";
import { businessPlaceHref } from "@/lib/business-url";
import { formatDateTime, humanizeCode } from "@/lib/format";
import { listReports, resolveReport, type Report, type ReportCategory, type ReportPerson, type ReportsPage, type ReportStatus } from "./actions";

const CATEGORIES: { key: ReportCategory; label: string }[] = [
  { key: "place_closed", label: "Place closed" },
  { key: "place_problem", label: "Place problem" },
  { key: "credits_not_accepted", label: "Credits not accepted" },
  { key: "guest_reported_by_business", label: "Guest reported by a place" },
  { key: "person_reported", label: "Person reported" },
  { key: "feedback", label: "Feedback" },
  { key: "contact", label: "Contact" },
];
const LABEL = Object.fromEntries(CATEGORIES.map((c) => [c.key, c.label])) as Record<ReportCategory, string>;

const LINK_CLASS = `w-fit rounded-sm font-semibold underline underline-offset-4 ${TOUCH_TARGET_CLASS} ${FOCUS_RING_CLASS}`;

const personName = (p: ReportPerson) => [p.name ?? "Guest", p.code ? `#${p.code}` : null, p.deleted ? "closed account" : null].filter(Boolean).join(" · ");

/** A person, and their WhatsApp when the account holds a phone. */
function Person({ label, person }: { label: string; person: ReportPerson }) {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="break-words">{`${label} ${personName(person)}`}</span>
      {person.phone ? (
        <a href={`https://wa.me/${person.phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer" className={LINK_CLASS}>
          {`WhatsApp ${person.phone}`}
        </a>
      ) : null}
    </span>
  );
}

/** What staff answered, on a resolved report. */
function answerText(r: Report): string {
  const what = r.resolution === "closed" ? "Place closed" : r.resolution === "still_open" ? "Still open" : "Resolved";
  return [r.resolved_at ? `${what} ${formatDateTime(r.resolved_at)}` : what, r.resolved_by_email].filter(Boolean).join(" · ");
}

function Row({ r, onResolve }: { r: Report; onResolve: () => void }) {
  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between" data-admin-report={r.category}>
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Chip>{LABEL[r.category] ?? humanizeCode(r.category)}</Chip>
          {r.reason ? <Chip>{humanizeCode(r.reason)}</Chip> : null}
          <span className="text-muted-foreground">{formatDateTime(r.created_at)}</span>
        </div>
        {r.place ? (
          <PlaceDoor href={businessPlaceHref(r.place.id, "admin")} className={`w-fit rounded-sm font-semibold break-words underline-offset-2 hover:underline ${FOCUS_RING_CLASS}`}>
            {r.place.name ?? "Unnamed place"}
          </PlaceDoor>
        ) : null}
        {r.reported ? <Person label="About" person={r.reported} /> : null}
        {r.note ? <p className="border-border border-l-2 pl-3 break-words whitespace-pre-line">{r.note}</p> : null}
        <span className="text-muted-foreground">
          {r.contact ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="break-words">{`From ${r.contact.name ?? "a visitor of mesita.ai"}`}</span>
              <a href={`mailto:${r.contact.email}`} className={`break-all ${LINK_CLASS}`}>{r.contact.email}</a>
            </span>
          ) : r.guest ? (
            <Person label="From" person={r.guest} />
          ) : (
            `From ${r.member_email ?? "someone at the place"}`
          )}
        </span>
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
        {r.status === "resolved" ? (
          <p className="text-muted-foreground break-words">{[answerText(r), r.resolution_note].filter(Boolean).join(": ")}</p>
        ) : null}
      </div>
      {r.status === "open" ? (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2">
          {r.category === "place_closed" ? (
            <Link href="/credit-lines?tab=closures" className={`text-sm ${LINK_CLASS}`}>
              Close the place
            </Link>
          ) : null}
          <Button tone="secondary" size="sm" onClick={onResolve}>
            {r.category === "place_closed" ? "Still open" : "Resolve"}
          </Button>
        </div>
      ) : null}
    </li>
  );
}

export function ReportsClient({ initial }: { initial: ({ ok: true } & ReportsPage) | { ok: false; error: string } }) {
  const [page, setPage] = useState<ReportsPage | null>(initial.ok ? initial : null);
  const [loadError, setLoadError] = useState(initial.ok ? null : initial.error);
  const [category, setCategory] = useState<ReportCategory | null>(null);
  const [status, setStatus] = useState<ReportStatus>("open");
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Report | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Only the last read asked for lands: a slow one never paints under a new filter.
  const asked = useRef(0);

  const load = async (nextCategory: ReportCategory | null, nextStatus: ReportStatus, older = false) => {
    const turn = ++asked.current;
    setCategory(nextCategory);
    setStatus(nextStatus);
    setBusy(true);
    const shown = older ? page : null;
    try {
      const res = await listReports(nextCategory, nextStatus, shown?.next ?? null);
      if (turn !== asked.current) return;
      setLoadError(res.ok ? null : res.error);
      if (res.ok) setPage({ ...res, reports: [...(shown?.reports ?? []), ...res.reports] });
      else if (!older) setPage(null);
    } catch (e) {
      if (turn !== asked.current) return;
      setLoadError(e instanceof Error ? e.message : String(e));
      if (!older) setPage(null);
    } finally {
      if (turn === asked.current) setBusy(false);
    }
  };
  const pick = (c: ReportCategory | null, s: ReportStatus) => {
    setDone(null);
    void load(c, s);
  };

  const confirm = async () => {
    if (!asking) return;
    setError(null);
    if (!note.trim()) return setError("Write a note saying what you did.");
    const res = await resolveReport(asking.id, note.trim());
    if (!res.ok) return setError(res.error);
    setDone(res.resolved > 1 ? `${res.resolved} reports resolved.` : "Report resolved.");
    setAsking(null);
    await load(category, status);
  };

  const counts = page?.counts ?? {};
  const open = Object.values(counts).reduce((sum, n) => sum + (n ?? 0), 0);
  const withCount = (label: string, n: number) => (page && n > 0 ? `${label} · ${n}` : label);

  return (
    <>
      {done ? <Notice tone="success">{done}</Notice> : null}
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Status">
          <ChoicePill active={status === "open"} onClick={() => pick(category, "open")}>{withCount("Open", open)}</ChoicePill>
          <ChoicePill active={status === "resolved"} onClick={() => pick(category, "resolved")}>Resolved</ChoicePill>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Category">
          <ChoicePill active={category === null} onClick={() => pick(null, status)}>All</ChoicePill>
          {CATEGORIES.map((c) => (
            <ChoicePill key={c.key} active={category === c.key} onClick={() => pick(c.key, status)}>
              {status === "open" ? withCount(c.label, counts[c.key] ?? 0) : c.label}
            </ChoicePill>
          ))}
        </div>
      </div>

      <SectionCard
        icon={<FlagIcon aria-hidden />}
        title={category ? LABEL[category] : "All reports"}
        subtitle={status === "open" ? "Waiting for an answer. A report alone changes nothing." : "What was answered, by whom and how."}
      >
        <div className="flex flex-col gap-4" aria-busy={busy}>
          {loadError ? (
            <Notice>
              <span className="flex flex-col items-start gap-3">
                <span>{`Couldn't load the reports: ${loadError}`}</span>
                <Button tone="secondary" size="sm" disabled={busy} onClick={() => void load(category, status)}>Try again</Button>
              </span>
            </Notice>
          ) : null}
          {page && page.reports.length === 0 ? <EmptyState>{status === "open" ? "No open reports." : "No resolved reports."}</EmptyState> : null}
          {page && page.reports.length > 0 ? (
            <ul className={`divide-border flex flex-col divide-y ${busy ? "opacity-60" : ""}`}>
              {page.reports.map((r) => (
                <Row key={r.id} r={r} onResolve={() => { setError(null); setDone(null); setNote(""); setAsking(r); }} />
              ))}
            </ul>
          ) : null}
          {page?.next ? (
            <Button tone="secondary" size="sm" className="self-start" disabled={busy} onClick={() => void load(category, status, true)}>Older</Button>
          ) : null}
        </div>
      </SectionCard>

      <ConfirmDialog
        open={asking !== null}
        error={error}
        title={asking?.category === "place_closed" ? "Still open?" : "Resolve this report?"}
        body={
          asking ? (
            <div className="flex flex-col gap-2 text-sm">
              <p>
                {asking.category === "place_closed"
                  ? `You checked and ${asking.place?.name ?? "the place"} is open: every open report that it closed is answered, and nothing changes for the place.`
                  : "It leaves the open list and nothing else changes. Say what you did."}
              </p>
              <TextAreaField label="Note" rows={3} maxLength={500} value={note} onChange={setNote} />
            </div>
          ) : null
        }
        confirmLabel={asking?.category === "place_closed" ? "Still open" : "Resolve"}
        onConfirm={confirm}
        onCancel={() => setAsking(null)}
      />
    </>
  );
}
