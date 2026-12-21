"use client";

// The list on Revisions › Reports: every report, newest first, in one table
// with nothing to press (Pato, 2026-12-18, MESITA-7449: "there is no open or
// resolved … just mention [it] as logs in a list"). Type says what
// happened and Reported by says who told us; a consumer reported by a place and
// one reported by another consumer are the same type.

import { useState } from "react";
import { FlagIcon } from "@phosphor-icons/react";
import { Button, EmptyState, FOCUS_RING_CLASS, Notice, SectionCard, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import { PlaceName } from "@/components/PlaceName";
import { formatDateTime, humanizeCode } from "@/lib/format";
import { listReports, type Report, type ReportCategory, type ReportPerson, type ReportsPage } from "./actions";

const LABEL: Record<ReportCategory, string> = {
  place_closed: "Place closed",
  place_problem: "Place problem",
  credits_not_accepted: "Credits not accepted",
  guest_reported_by_business: "Consumer reported",
  person_reported: "Consumer reported",
  feedback: "Feedback",
  contact: "Contact",
  investor: "Investors",
};

const LINK_CLASS = `rounded-ds-sm underline underline-offset-4 ${FOCUS_RING_CLASS}`;

const personName = (p: ReportPerson) => [p.name ?? "Consumer", p.code ? `#${p.code}` : null, p.deleted ? "closed account" : null].filter(Boolean).join(" · ");

/** Who sent it: a consumer, a visitor of mesita.ai, or the place and who wrote for it. */
const senderName = (r: Report) =>
  r.contact
    ? (r.contact.name ?? "a visitor of mesita.ai")
    : r.guest
    ? personName(r.guest)
    : r.sender === "business"
      ? [r.place?.name ?? "a place", r.member_email ? `(${r.member_email})` : null].filter(Boolean).join(" ")
      : "a consumer";

const whatsapp = (phone: string) => `https://wa.me/${phone.replace(/\D/g, "")}`;

/** Who or what the report is about: a consumer, a place, or nothing. */
function About({ r }: { r: Report }) {
  if (r.reported) {
    return r.reported.phone ? (
      <a href={whatsapp(r.reported.phone)} target="_blank" rel="noreferrer" className={LINK_CLASS}>
        {personName(r.reported)}
      </a>
    ) : (
      personName(r.reported)
    );
  }
  return r.place ? <PlaceName id={r.place.id}>{r.place.name ?? "Unnamed place"}</PlaceName> : "—";
}

function Row({ r }: { r: Report }) {
  const link = r.contact ? `mailto:${r.contact.email}` : r.guest?.phone ? whatsapp(r.guest.phone) : null;
  return (
    <Tr data-admin-report={r.category}>
      <Td className="font-semibold whitespace-nowrap">{LABEL[r.category] ?? humanizeCode(r.category)}</Td>
      <Td className="whitespace-nowrap">{senderName(r)}</Td>
      <Td className="whitespace-nowrap">
        {link ? (
          <a href={link} target="_blank" rel="noreferrer" className={LINK_CLASS}>
            {r.contact?.email ?? r.guest?.phone}
          </a>
        ) : (
          "—"
        )}
      </Td>
      <Td className="whitespace-nowrap">
        <About r={r} />
      </Td>
      <Td className="min-w-48 whitespace-pre-line [overflow-wrap:anywhere]">{[r.reason ? humanizeCode(r.reason) : null, r.note].filter(Boolean).join(": ") || "—"}</Td>
      <Td className="whitespace-nowrap">{formatDateTime(r.created_at)}</Td>
    </Tr>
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
    <SectionCard icon={<FlagIcon aria-hidden />} title="Reports">
      <div className="flex flex-col gap-ds-lg" aria-busy={busy}>
        {page && page.reports.length === 0 ? <EmptyState>No reports.</EmptyState> : null}
        {page && page.reports.length > 0 ? (
          <Table>
            <THead>
              <Tr>
                {["Type", "Reported by", "Contact", "About", "Note", "Date"].map((h) => (
                  <Th key={h}>{h}</Th>
                ))}
              </Tr>
            </THead>
            <TBody>
              {page.reports.map((r) => (
                <Row key={r.id} r={r} />
              ))}
            </TBody>
          </Table>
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
