import { placeDateTime } from "@mesita/place-profile/lib/place-time";
import { callFunction } from "./functions";
import { isPlaceId } from "./place";
import type { Session } from "./session";
import { clock, dayLine } from "./slots";

// One request for a table, as the server tells it (consumer-reservations-list).
// A request never looks like a table: only `held` is one. Server only.

/** What the page says of it, each with its own headline and next step. */
export type TableKind = "sent" | "calling" | "offer" | "held" | "change" | "refused" | "placeCancelled" | "youCancelled" | "failed" | "expired" | "done";

export type Table = {
  id: string;
  kind: TableKind;
  placeId: string | null;
  placeName: string;
  timezone: string | null;
  at: string;
  people: number;
  name: string;
  reference: string | null;
  /** The sentence under the headline: a key of `reservations.note`. */
  note: { key: string; values?: Record<string, string> } | null;
  /** The place's other times, soonest first; `until`, when they end. */
  offers: Array<{ date: string; time: string; note: string | null }>;
  until: string | null;
  /** The change a held table's place asks for. */
  change: { at: string; people: number } | null;
  /** Whether the person may still call it off. */
  cancellable: boolean;
  /** Whether asking this place again makes sense. */
  askAgain: boolean;
};

type Row = Record<string, unknown>;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const time = (v: unknown) => Date.parse(text(v));

/** Why no table was booked, in the server's words (`end_reason`). */
const END_REASONS = new Set(["no_number", "test_no_phone", "closed", "our_side", "out_of_time", "no_answer", "nobody_books", "wrong_number", "unread", "offer_unanswered", "offer_gone"]);
const NO_USE_ASKING = new Set(["no_number", "closed", "wrong_number"]);

/** "Friday 9 January, 8:00 pm", on the place's clock. */
export function whenLine(iso: string, timezone: string | null, language: string): string {
  const at = placeDateTime(iso, timezone);
  return at ? `${dayLine(at.date, language)}, ${clock(at.time)}` : "";
}

function offersOf(row: Row, at: string, timezone: string | null, now: number): Table["offers"] {
  const own = placeDateTime(at, timezone)?.date ?? "";
  const here = placeDateTime(new Date(now).toISOString(), timezone);
  return (Array.isArray(row.alternatives) ? row.alternatives : [])
    .filter((o): o is Row => Boolean(o) && typeof o === "object" && /^\d{2}:\d{2}$/.test(text((o as Row).time)))
    .map((o) => ({ date: text(o.date) || own, time: text(o.time), note: text(o.note) || null }))
    .filter((o) => !here || `${o.date} ${o.time}` > `${here.date} ${here.time}`)
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
}

export function tableFrom(row: Row, language: string, now = Date.now()): Table | null {
  const at = text(row.reserved_at);
  if (!text(row.id) || !Number.isFinite(Date.parse(at))) return null;
  const place = (row.place ?? null) as Row | null;
  const timezone = text(place?.timezone) || null;
  const line = (iso: unknown) => whenLine(text(iso), timezone, language);
  const state = text(row.state);
  const running = row.attempts_state === "running";
  const calls = Number(row.call_attempts) || 0;
  const next = time(row.next_attempt_at);
  const until = text(row.pending_until) || null;
  const offers = state === "pending" && !running ? offersOf(row, at, timezone, now) : [];
  const change = state === "confirmed" && row.change_state === "proposed" && time(row.change_expires_at) > now && (row.change_reserved_at || row.change_party_size)
    ? { at: text(row.change_reserved_at) || at, people: Number(row.change_party_size) || Number(row.party_size) }
    : null;
  const reason = text(row.end_reason);
  const ended = (plain: string) => ({ key: END_REASONS.has(reason) ? `end.${reason}` : plain });

  let kind: TableKind;
  let note: Table["note"] = null;
  switch (text(row.ticket_status)) {
    case "calling":
      kind = "calling";
      break;
    case "confirmed": {
      kind = change ? "change" : "held";
      const terms = text(row.confirmed_terms).replace(/[.\s]+$/, "");
      if (!change) note = terms ? { key: "terms", values: { terms } } : { key: "giveName" };
      break;
    }
    case "completed":
      kind = "done";
      break;
    case "declined":
      kind = "refused";
      break;
    case "cancelled":
      if (state === "unreachable") [kind, note] = ["failed", ended("noAnswer")];
      else kind = row.cancelled_by === "consumer" ? "youCancelled" : "placeCancelled";
      break;
    case "expired":
      if (state === "unresolved") [kind, note] = ["failed", ended("noTable")];
      else kind = "expired";
      break;
    default:
      if (offers.length > 0) kind = "offer";
      else {
        kind = "sent";
        const waits = row.attempts_state === "scheduled" && next > now + 60_000;
        if (calls > 0 && row.attempts_state === "scheduled") note = waits ? { key: "callAgainAt", values: { when: line(row.next_attempt_at) } } : { key: "callAgain" };
        else note = waits ? { key: "callAt", values: { when: line(row.next_attempt_at) } } : { key: "callNow" };
      }
  }
  const live = kind === "sent" || kind === "calling" || kind === "offer" || kind === "held" || kind === "change";
  return {
    id: text(row.id),
    kind,
    placeId: isPlaceId(place?.id) ? place.id : null,
    placeName: text(place?.name),
    timezone,
    at,
    people: Number(row.party_size) || 0,
    name: [row.guest_first_name, row.guest_last_name].map(text).filter(Boolean).join(" "),
    reference: text(row.reference_code) || null,
    note,
    offers,
    until,
    change,
    cancellable: live && Date.parse(until ?? at) > now,
    askAgain: !live && kind !== "done" && !NO_USE_ASKING.has(reason),
  };
}

export type TableAnswer = { ok: true; table: Table | null } | { ok: false; signedOut: boolean };

/** One of this person's requests; `table` null when it is not on their account. */
export async function readTable(session: Session, id: string, language: string): Promise<TableAnswer> {
  const answer = await callFunction<{ reservations?: Row[] }>("consumer-reservations-list", { scope: "all", limit: 1, id }, { access: session.access });
  if (!answer.ok) return { ok: false, signedOut: answer.status === 401 };
  const row = (Array.isArray(answer.data.reservations) ? answer.data.reservations : []).find((r) => r?.id === id);
  return { ok: true, table: row ? tableFrom(row, language) : null };
}
