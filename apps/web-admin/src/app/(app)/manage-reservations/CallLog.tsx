import { Collapsible, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { AdminReservationCallEntry, AdminReservationCallLeg } from "./actions";

// One reservation's calls (MESITA-5562): a row per call on each of its four
// legs, oldest first, then each leg's own last line. A leg's line is never
// rewritten by another leg, so the booking line still says why a ticket ended
// after a reminder or a notice was skipped.
// Design pass (MESITA-5684): below md each call is one stacked row (the call
// and its result, then its clock and length, then what happened), so nothing
// scrolls sideways at 375 px; from md the six-column table.

const LEG_LABEL: Record<AdminReservationCallLeg["leg"], string> = {
  booking: "Booking",
  guest_call: "Guest call",
  notice: "Notice",
  reminder: "Reminder",
};

/**
 * The zone the clocks are shown in, and its name for the column header: the
 * place's own, or UTC when the place has none or one the runtime does not
 * know. Never the server's: a time under "place time" is the place's time
 * (MESITA-5654).
 */
export function callLogZone(timeZone: string | null | undefined): { timeZone: string; label: string } {
  if (timeZone) {
    try {
      new Intl.DateTimeFormat("en-GB", { timeZone });
      return { timeZone, label: "place time" };
    } catch {
      // Not a zone this runtime knows: fall through to UTC.
    }
  }
  return { timeZone: "UTC", label: "UTC" };
}

function clock(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return "—";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(at);
}

function duration(secs: number | null | undefined): string {
  if (typeof secs !== "number") return "—";
  return secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min ${secs % 60} s`;
}

/** How many calls a reservation has logged, across its legs. */
export function callCount(legs: AdminReservationCallLeg[]): number {
  return legs.reduce((n, l) => n + l.entries.length, 0);
}

type Row = { key: string; label: string; e: AdminReservationCallEntry };

/** Every call, leg by leg, oldest first within its leg. */
function rowsOf(legs: AdminReservationCallLeg[]): Row[] {
  return legs.flatMap((l) => l.entries.map((e, i) => ({ key: `${l.leg}-${i}`, label: `${LEG_LABEL[l.leg]} ${e.n}`, e })));
}

/** Below md: one stacked row per call. */
function CallList({ rows, zone }: { rows: Row[]; zone: { timeZone: string; label: string } }) {
  return (
    <div className="md:hidden">
      <p className="type-label text-muted-foreground mt-3">Times in {zone.label}</p>
      <ol className="divide-border border-border mt-2 divide-y border-t">
        {rows.map(({ key, label, e }) => (
          <li key={key} className="flex flex-col gap-1 py-2.5 text-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-foreground font-semibold">{label}</span>
              <span className="text-muted-foreground type-meta min-w-0 [overflow-wrap:anywhere]">{e.result}</span>
            </div>
            <p className="text-muted-foreground type-meta tabular-nums">
              <span className="whitespace-nowrap">{clock(e.started_at, zone.timeZone)}</span>
              {" – "}
              <span className="whitespace-nowrap">{clock(e.ended_at, zone.timeZone)}</span>
              {" · "}
              <span className="whitespace-nowrap">{duration(e.duration_secs)}</span>
            </p>
            <p className="text-foreground [overflow-wrap:anywhere]">{e.outcome ?? "—"}</p>
            {e.summary ? (
              <p className="text-muted-foreground type-meta [overflow-wrap:anywhere]">{e.summary}</p>
            ) : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** From md: the table, one row per call. */
function CallTable({ rows, zone }: { rows: Row[]; zone: { timeZone: string; label: string } }) {
  return (
    <div className="hidden md:block">
      <Table className="mt-3">
        <THead>
          <Tr>
            <Th>Call</Th>
            <Th>Started ({zone.label})</Th>
            <Th>Ended ({zone.label})</Th>
            <Th numeric>Duration</Th>
            <Th>Result</Th>
            <Th>What happened</Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map(({ key, label, e }) => (
            <Tr key={key}>
              <Td className="align-top font-medium whitespace-nowrap">{label}</Td>
              <Td className="type-meta align-top whitespace-nowrap tabular-nums">{clock(e.started_at, zone.timeZone)}</Td>
              <Td className="type-meta align-top whitespace-nowrap tabular-nums">{clock(e.ended_at, zone.timeZone)}</Td>
              <Td numeric className="align-top whitespace-nowrap">
                {duration(e.duration_secs)}
              </Td>
              <Td className="align-top">{e.result}</Td>
              <Td className="min-w-56 align-top">
                <div>{e.outcome ?? "—"}</div>
                {e.summary ? <div className="text-muted-foreground type-meta mt-0.5">{e.summary}</div> : null}
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
    </div>
  );
}

export function CallLog({ legs, timeZone }: { legs: AdminReservationCallLeg[]; timeZone: string | undefined }) {
  const noted = legs.filter((l) => l.note);
  const calls = callCount(legs);
  const zone = callLogZone(timeZone);
  if (calls === 0 && noted.length === 0) return null;
  const rows = rowsOf(legs);
  return (
    <Collapsible summary={calls === 0 ? "Call notes" : calls === 1 ? "1 call" : `${calls} calls`}>
      {calls > 0 ? (
        <>
          <CallList rows={rows} zone={zone} />
          <CallTable rows={rows} zone={zone} />
        </>
      ) : null}
      {noted.length > 0 ? (
        <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
          {noted.map((l) => (
            <div key={l.leg} className="contents">
              <dt className="text-muted-foreground mt-1 sm:mt-0">{LEG_LABEL[l.leg]}, last line</dt>
              <dd className="text-foreground [overflow-wrap:anywhere]">{l.note}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Collapsible>
  );
}
