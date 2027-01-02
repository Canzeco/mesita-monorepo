import { isPlaceId } from "@/lib/place";
import { readSession } from "@/lib/session";
import { readTable } from "@/lib/table";

const TABLE_MS = 2 * 60 * 60 * 1000;
const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, "");
/** A calendar file's own escapes (RFC 5545), on one line. */
const plain = (v: string) => v.replace(/\s+/g, " ").replace(/([\\;,])/g, "\\$1");

/** "Add to calendar": a held table as a file, for the person whose it is. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = isPlaceId(id) ? await readSession() : null;
  const answer = session ? await readTable(session, id, "en") : null;
  const table = answer?.ok ? answer.table : null;
  if (!table || (table.kind !== "held" && table.kind !== "change")) return Response.redirect(new URL(isPlaceId(id) ? `/reservations/${id}` : "/", request.url), 303);
  const at = Date.parse(table.at);
  const file = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mesita//Go//EN",
    "BEGIN:VEVENT",
    `UID:${table.id}@mesita.ai`,
    `DTSTAMP:${stamp(Date.now())}`,
    `DTSTART:${stamp(at)}`,
    `DTEND:${stamp(at + TABLE_MS)}`,
    `SUMMARY:${plain(table.placeName)} (${table.people})`,
    `DESCRIPTION:${plain(table.name)}`,
    `URL:https://go.mesita.ai/reservations/${table.id}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  return new Response(file, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'attachment; filename="mesita.ics"', "Cache-Control": "no-store" },
  });
}
