import { Collapsible, Table, TBody, Td, Th, THead, Tr } from "@/components/admin-ui";
import type { AdminReservationCallLeg } from "./actions";

// One reservation's calls (MESITA-5562): a row per call on each of its four
// legs, oldest first, then each leg's own last line. A leg's line is never
// rewritten by another leg, so the booking line still says why a ticket ended
// after a reminder or a notice was skipped.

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
function callLogZone(timeZone: string | null | undefined): { timeZone: string; label: string } {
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

export function CallLog({ legs, timeZone }: { legs: AdminReservationCallLeg[]; timeZone: string | undefined }) {
  const noted = legs.filter((l) => l.note);
  const calls = callCount(legs);
  const zone = callLogZone(timeZone);
  if (calls === 0 && noted.length === 0) return null;
  return (
    <Collapsible summary={calls === 1 ? "1 call" : `${calls} calls`}>
      {calls > 0 ? (
        <Table>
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
            {legs.flatMap((l) =>
              l.entries.map((e, i) => (
                <Tr key={`${l.leg}-${i}`}>
                  <Td className="whitespace-nowrap">
                    {LEG_LABEL[l.leg]} {e.n}
                  </Td>
                  <Td className="whitespace-nowrap type-meta">{clock(e.started_at, zone.timeZone)}</Td>
                  <Td className="whitespace-nowrap type-meta">{clock(e.ended_at, zone.timeZone)}</Td>
                  <Td numeric>{duration(e.duration_secs)}</Td>
                  <Td>{e.result}</Td>
                  <Td>
                    <div>{e.outcome ?? "—"}</div>
                    {e.summary ? <div className="text-muted-foreground type-meta">{e.summary}</div> : null}
                  </Td>
                </Tr>
              )),
            )}
          </TBody>
        </Table>
      ) : null}
      {noted.length > 0 ? (
        <dl className="mt-3 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          {noted.map((l) => (
            <div key={l.leg} className="contents">
              <dt className="text-muted-foreground">{LEG_LABEL[l.leg]}, last line</dt>
              <dd>{l.note}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Collapsible>
  );
}
