import { Chip } from "@/components/admin-ui";
import type { AdminAppFeedback } from "@/components/reports/types";
import { formatAbsoluteUtc } from "@/lib/format";
import { WhoWhen } from "@/components/reports/WhoWhen";

// ONE GUEST'S APP FEEDBACK, read-only (MESITA-3029), drawn in ReportRow's
// three lines (MESITA-5738): line 1 is a neutral "App feedback" chip where a
// report names its place and reason, so a row about the app is told apart from
// a report on sight; then the note, wrapped, never cut (at most 1,000
// characters); then who and when, muted. The note is plain text: React
// escapes it.

export function AppFeedbackRow({ feedback }: { feedback: AdminAppFeedback }) {
  const name = feedback.first_name ?? "Member";
  const who = feedback.member_number ? `${name} · Member ${feedback.member_number}` : name;
  return (
    <li className="border-border flex min-w-0 flex-col gap-1.5 border-t py-4 first:border-t-0 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Chip>App feedback</Chip>
      </div>
      <p className="text-sm leading-relaxed break-words whitespace-pre-line">{feedback.note}</p>
      <WhoWhen who={who} at={feedback.created_at} when={formatAbsoluteUtc(feedback.created_at)} />
    </li>
  );
}
