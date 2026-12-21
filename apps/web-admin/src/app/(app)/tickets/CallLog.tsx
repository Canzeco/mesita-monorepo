import { Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { AdminReservationCallEntry, AdminReservationCallLeg } from "./reservations-actions";

// One reservation's calls (MESITA-5562): a row per call on each of its two
// legs, oldest first, then each leg's own last line. A leg's line is never
// rewritten by another leg, so the booking line still says why a ticket ended
// after a notice was skipped.
// Design pass (MESITA-5684): below md each call is one stacked row (the call
// and its result, then its clock and length, then what happened), so nothing
// scrolls sideways at 375 px; from md the six-column table.

const LEG_LABEL: Record<AdminReservationCallLeg["leg"], string> = {
  booking: "Booking",
  notice: "Notice",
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
function callCount(legs: AdminReservationCallLeg[]): number {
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
      <p className="text-ds-caption-2 text-ds-muted mt-ds-md">Times in {zone.label}</p>
      <ol className="divide-ds-separator border-ds-separator mt-ds-sm divide-y border-t">
        {rows.map(({ key, label, e }) => (
          <li key={key} className="flex flex-col gap-ds-xs py-ds-md text-ds-subhead">
            <div className="flex flex-wrap items-baseline justify-between gap-x-ds-md gap-y-0.5">
              <span className="text-ds-ink font-semibold">{label}</span>
              <span className="text-ds-muted text-ds-caption-2 min-w-0 [overflow-wrap:anywhere]">{e.result}</span>
            </div>
            <p className="text-ds-muted text-ds-caption-2 tabular-nums">
              <span className="whitespace-nowrap">{clock(e.started_at, zone.timeZone)}</span>
              {" – "}
              <span className="whitespace-nowrap">{clock(e.ended_at, zone.timeZone)}</span>
              {" · "}
              <span className="whitespace-nowrap">{duration(e.duration_secs)}</span>
            </p>
            <p className="text-ds-ink [overflow-wrap:anywhere]">{e.outcome ?? "—"}</p>
            {e.summary ? (
              <p className="text-ds-muted text-ds-caption-2 [overflow-wrap:anywhere]">{e.summary}</p>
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
      <Table className="mt-ds-md">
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
              <Td className="align-top font-semibold whitespace-nowrap">{label}</Td>
              <Td className="text-ds-caption-2 align-top whitespace-nowrap tabular-nums">{clock(e.started_at, zone.timeZone)}</Td>
              <Td className="text-ds-caption-2 align-top whitespace-nowrap tabular-nums">{clock(e.ended_at, zone.timeZone)}</Td>
              <Td numeric className="align-top whitespace-nowrap">
                {duration(e.duration_secs)}
              </Td>
              <Td className="align-top">{e.result}</Td>
              <Td className="min-w-56 align-top">
                <div>{e.outcome ?? "—"}</div>
                {e.summary ? <div className="text-ds-muted text-ds-caption-2 mt-0.5">{e.summary}</div> : null}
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
    <>
      {calls > 0 ? (
        <>
          <CallList rows={rows} zone={zone} />
          <CallTable rows={rows} zone={zone} />
        </>
      ) : null}
      {noted.length > 0 ? (
        <dl className="mt-ds-md grid grid-cols-1 gap-x-ds-lg gap-y-ds-xs text-ds-subhead sm:grid-cols-[max-content_minmax(0,1fr)]">
          {noted.map((l) => (
            <div key={l.leg} className="contents">
              <dt className="text-ds-muted mt-ds-xs sm:mt-0">{LEG_LABEL[l.leg]}, last line</dt>
              <dd className="text-ds-ink [overflow-wrap:anywhere]">{l.note}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}
