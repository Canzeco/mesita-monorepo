import { Chip, FOCUS_RING_CLASS } from "@/components/admin-ui";
import type { AdminPlaceReport } from "@/components/reports/types";
import { businessPlaceHref } from "@/lib/business-url";
import { PlaceDoor } from "@/components/PlaceDoor";
import { formatAbsoluteUtc } from "@/lib/format";
import { reportReasonLabel } from "@/lib/report-reasons";
import { WhoWhen } from "@/components/reports/WhoWhen";

// ONE GUEST REPORT, read-only (MESITA-3024). Every feedback row reads the
// same three lines (design pass, MESITA-5738):
//   line 1  what it is about: the place (a link to its Admin tab, where
//           Reports lives; left out when `showPlace` is false) and the reason
//           as a neutral chip. A long place name wraps, never widens the row.
//   line 2  what they wrote, wrapped, never cut (at most 500 characters); a
//           report sent without a note says so, muted
//   line 3  who and when, muted; the time never breaks across lines
// The note is plain text: React escapes it.

function guestLine(r: AdminPlaceReport): string {
  const name = r.first_name ?? "Member";
  return r.member_number ? `${name} · Member ${r.member_number}` : name;
}

export function ReportRow({
  report,
  showPlace,
}: {
  report: AdminPlaceReport;
  showPlace: boolean;
}) {
  return (
    <li className="border-border flex min-w-0 flex-col gap-1.5 border-t py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        {showPlace ? (
          <PlaceDoor
            href={businessPlaceHref(report.place_id, "admin")}
            className={`min-w-0 rounded-full text-sm font-semibold break-words underline-offset-2 hover:underline ${FOCUS_RING_CLASS}`}
          >
            {report.place_name}
          </PlaceDoor>
        ) : null}
        <Chip>{reportReasonLabel(report.reason)}</Chip>
      </div>
      {report.note ? (
        <p className="text-sm leading-relaxed break-words whitespace-pre-line">{report.note}</p>
      ) : (
        <p className="text-muted-foreground text-sm italic">No note.</p>
      )}
      <WhoWhen who={guestLine(report)} at={report.created_at} when={formatAbsoluteUtc(report.created_at)} />
    </li>
  );
}
