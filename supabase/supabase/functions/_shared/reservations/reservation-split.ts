// The flat ticket ↔ the three tables (MESITA-5451). Pure: no I/O.
//
// The Edge Functions keep one flat ticket (ReservationDoc: attempts_state,
// callback_next_attempt_at, change_state, …), so every leg's patch logic and
// every JSON response stays as it was. Storage is three tables:
//   reservations          the reservation itself (was reservation_tickets)
//   reservation_calls     one row per kind: attempt · callback · notice · reminder
//   reservation_changes   one row per proposal; the newest is the ticket's change
// reservation-doc.ts (the one writer) splits a patch with splitPatch and hands
// the parts to SQL reservation_write; readers ask for flat columns, strip the
// moved ones with ticketSelect and get them back from flattenLegs.

export const CALL_KINDS = ["attempt", "callback", "notice", "reminder"] as const;
export type CallKind = typeof CALL_KINDS[number];

/** Flat field → [kind, reservation_calls column]. 24 fields; the 25th,
 *  last_call_state, is every call's `note` (NOTE_FIELD). Every kind keeps its
 *  own `log`, one row per call (MESITA-5562). */
export const CALL_FIELDS: Readonly<Record<string, readonly [CallKind, string]>> = {
  attempts_state: ["attempt", "status"],
  call_attempts: ["attempt", "attempts"],
  attempts_planned: ["attempt", "planned"],
  next_attempt_at: ["attempt", "next_at"],
  last_called_at: ["attempt", "last_at"],
  last_conversation_id: ["attempt", "conversation_id"],
  attempts: ["attempt", "log"],
  callback_state: ["callback", "status"],
  callback_attempts: ["callback", "attempts"],
  callback_next_attempt_at: ["callback", "next_at"],
  callback_at: ["callback", "last_at"],
  callback_conversation_id: ["callback", "conversation_id"],
  callback_log: ["callback", "log"],
  notice_state: ["notice", "status"],
  notice_kind: ["notice", "subkind"],
  notice_attempts: ["notice", "attempts"],
  notice_next_at: ["notice", "next_at"],
  notice_conversation_id: ["notice", "conversation_id"],
  notice_log: ["notice", "log"],
  reminder_state: ["reminder", "status"],
  reminder_attempts: ["reminder", "attempts"],
  reminder_at: ["reminder", "next_at"],
  reminder_conversation_id: ["reminder", "conversation_id"],
  reminder_log: ["reminder", "log"],
};

/** decision (MESITA-5451): the ticket's one "what happened last" line is
 *  written onto each call the same patch touches (the booking call when it
 *  touches none). It is read back as the booking call's note, the line that
 *  says where the booking stands (MESITA-5654): a reminder or a notice
 *  skipped later never replaces it. A ticket whose booking call has no note
 *  reads the newest note of its other calls. */
export const NOTE_FIELD = "last_call_state";

/** Flat field → reservation_changes column. change_state "none" = no row. */
export const CHANGE_FIELDS: Readonly<Record<string, string>> = {
  change_state: "status",
  change_reserved_at: "reserved_at",
  change_party_size: "party_size",
  change_note: "note",
  change_proposed_at: "proposed_at",
  change_expires_at: "expires_at",
  change_answered_at: "answered_at",
};

/** Flat names of the reservation's own columns that differ from the table's
 *  (MESITA-5451 renamed `state` to `status`; JSON keeps `state`). */
export const ROW_COLUMNS: Readonly<Record<string, string>> = { state: "status" };

/** The 32 flat fields that live outside the reservations table. */
export const MOVED_FIELDS: ReadonlySet<string> = new Set([
  ...Object.keys(CALL_FIELDS),
  NOTE_FIELD,
  ...Object.keys(CHANGE_FIELDS),
]);

/** A call row as stored (the columns flattenLegs reads). */
export type CallRow = {
  reservation_id: string;
  kind: string;
  subkind: string | null;
  status: string;
  attempts: number;
  planned: number;
  next_at: string | null;
  last_at: string | null;
  conversation_id: string | null;
  log: unknown;
  note: string | null;
  updated_at: string;
};
export const CALL_COLUMNS =
  "reservation_id, kind, subkind, status, attempts, planned, next_at, last_at, conversation_id, log, note, updated_at";

export type ChangeRow = {
  id: string;
  reservation_id: string;
  status: string;
  reserved_at: string | null;
  party_size: number | null;
  note: string | null;
  proposed_at: string;
  expires_at: string | null;
  answered_at: string | null;
};
export const CHANGE_COLUMNS = "id, reservation_id, status, reserved_at, party_size, note, proposed_at, expires_at, answered_at";

/** What a ticket's call of each kind reads as before it has a row (the old
 *  columns' defaults). */
export const CALL_DEFAULTS: Readonly<Record<CallKind, Omit<CallRow, "reservation_id" | "kind" | "updated_at">>> = {
  attempt: { subkind: null, status: "idle", attempts: 0, planned: 2, next_at: null, last_at: null, conversation_id: null, log: [], note: null },
  callback: { subkind: null, status: "none", attempts: 0, planned: 0, next_at: null, last_at: null, conversation_id: null, log: [], note: null },
  notice: { subkind: null, status: "none", attempts: 0, planned: 0, next_at: null, last_at: null, conversation_id: null, log: [], note: null },
  reminder: { subkind: null, status: "idle", attempts: 0, planned: 0, next_at: null, last_at: null, conversation_id: null, log: [], note: null },
};

export type SplitPatch = {
  row: Record<string, unknown>;
  calls: Partial<Record<CallKind, Record<string, unknown>>>;
  change: Record<string, unknown> | null;
};

/** A validated flat patch → its three parts. `row` keeps the flat names of
 *  the ticket's own columns (the caller remaps project_id). Throws on
 *  change_state "none": a change is never un-proposed, only answered. */
export function splitPatch(patch: Record<string, unknown>): SplitPatch {
  const row: Record<string, unknown> = {};
  const calls: Partial<Record<CallKind, Record<string, unknown>>> = {};
  let change: Record<string, unknown> | null = null;
  let note: { v: unknown } | null = null;
  for (const [k, v] of Object.entries(patch)) {
    const call = CALL_FIELDS[k];
    if (call) {
      (calls[call[0]] ??= {})[call[1]] = v;
    } else if (k in CHANGE_FIELDS) {
      if (k === "change_state" && v === "none") throw new Error("change_state none is not writable");
      (change ??= {})[CHANGE_FIELDS[k]] = v;
    } else if (k === NOTE_FIELD) {
      note = { v };
    } else {
      row[ROW_COLUMNS[k] ?? k] = v;
    }
  }
  if (note) {
    const kinds = Object.keys(calls) as CallKind[];
    for (const kind of kinds.length ? kinds : ["attempt" as const]) (calls[kind] ??= {}).note = note.v;
  }
  return { row, calls, change };
}

/** `at`: the same instant (a timestamp read back from the API need not be
 *  spelled as the database spells it); null only equals null (MESITA-5851). */
export type GuardOp = "eq" | "neq" | "in" | "not_in" | "is_null" | "not_null" | "lt" | "lte" | "at";
/** One compare-and-swap condition on a flat field. */
export type FlatGuard = { field: string; op: GuardOp; v?: unknown };
/** The SQL shape reservation_write reads. */
export type SqlGuard = { t: "row" | CallKind | "change"; c: string; op: GuardOp; v: unknown };

/** Flat guards → reservation_write's. `rowName` maps a ticket column's flat
 *  name to its column (project_id → place_id). */
export function splitGuards(guards: FlatGuard[], rowName: (f: string) => string = (f) => f): SqlGuard[] {
  return guards.map((g) => {
    const v = g.v ?? null;
    const call = CALL_FIELDS[g.field];
    if (call) return { t: call[0], c: call[1], op: g.op, v };
    if (g.field in CHANGE_FIELDS) return { t: "change", c: CHANGE_FIELDS[g.field], op: g.op, v };
    if (g.field === NOTE_FIELD) throw new Error("last_call_state cannot be a guard");
    return { t: "row", c: rowName(ROW_COLUMNS[g.field] ?? g.field), op: g.op, v };
  });
}

/** writeReservation's equality `match` as guards. */
export function matchGuards(match: Record<string, unknown> | undefined): FlatGuard[] {
  return Object.entries(match ?? {}).map(([field, v]) => ({ field, op: "eq" as const, v }));
}

/** Top-level comma split of a PostgREST select (embeds keep their commas). */
export function selectItems(select: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of select) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The moved fields a flat select asks for. */
export function movedIn(select: string): string[] {
  return selectItems(select).filter((i) => MOVED_FIELDS.has(i));
}

/** A flat select → the reservations table's: moved fields out, `id` in when
 *  any were asked for (flattenLegs joins on it), renamed columns aliased back
 *  to their flat names (`state:status`). */
export function ticketSelect(select: string): string {
  const items = selectItems(select);
  const kept = items.filter((i) => !MOVED_FIELDS.has(i)).map((i) => ROW_COLUMNS[i] ? `${i}:${ROW_COLUMNS[i]}` : i);
  if (kept.length !== items.length && !kept.includes("id")) kept.unshift("id");
  return kept.join(", ");
}

/** One ticket's flat moved fields, from its calls and changes. */
export function legsOf(
  calls: CallRow[],
  changes: ChangeRow[],
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const kind of CALL_KINDS) {
    const c = calls.find((r) => r.kind === kind) ?? CALL_DEFAULTS[kind];
    for (const [flat, [k, col]] of Object.entries(CALL_FIELDS)) {
      if (k === kind) out[flat] = (c as Record<string, unknown>)[col] ?? null;
    }
  }
  const noted = calls
    .filter((c) => c.note !== null && c.note !== undefined)
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  out[NOTE_FIELD] = (noted.find((c) => c.kind === "attempt") ?? noted[0])?.note ?? null;
  const latest = [...changes].sort((a, b) =>
    b.proposed_at.localeCompare(a.proposed_at) || b.id.localeCompare(a.id)
  )[0];
  for (const [flat, col] of Object.entries(CHANGE_FIELDS)) {
    out[flat] = latest ? (latest as Record<string, unknown>)[col] ?? null : null;
  }
  out.change_state = latest ? latest.status : "none";
  return out;
}

/** Adds the asked-for moved fields to each ticket row (in place order kept);
 *  drops `id` again when the caller did not ask for it. */
export function flattenLegs<T extends Record<string, unknown>>(
  rows: T[],
  select: string,
  calls: CallRow[],
  changes: ChangeRow[],
): T[] {
  const want = movedIn(select);
  if (want.length === 0) return rows;
  const keepId = selectItems(select).includes("id");
  return rows.map((r) => {
    const id = String(r.id);
    const legs = legsOf(
      calls.filter((c) => c.reservation_id === id),
      changes.filter((c) => c.reservation_id === id),
    );
    const out: Record<string, unknown> = { ...r };
    for (const f of want) out[f] = legs[f];
    if (!keepId) delete out.id;
    return out as T;
  });
}
