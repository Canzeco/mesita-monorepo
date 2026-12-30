// The one push sender (MESITA-5723). Every push a guest's phone gets goes
// through here: one Me › Notifications row, one event type, one subject. The
// caller writes the row first, then hands it here; which sentence each kind of
// event says stays with its domain (reservations: _shared/reservations/push.ts),
// and the sentences themselves, in two languages, are ./push-text.ts.
//
//   · the language (MESITA-5826): each device's push is written in the
//     guest's saved language (consumers.locale), else the language that
//     device registered with (consumer_push_tokens.locale), else English. Two
//     devices in different languages each get their own. While the
//     `guest_language` flag is off every push is English, as the app is;
//
//   · the switch: before anything else the sender asks pushAllowed(eventType)
//     (./policy.ts). A switch that is off sends nothing and takes no try; the
//     row in Me › Notifications is there either way;
//   · once per notification row (MESITA-5621, MESITA-5638): a try is taken by
//     one atomic write (SQL consumer_push_event_claim), so of two callers
//     arriving together one sends and the other sends nothing;
//   · a row is tried three times at most, and a guest with no device uses up
//     no try;
//   · a try counts as sent only when Expo took the push for at least one
//     device: Expo answers 200 with one ticket per token, and a ticket can be
//     an error. A token Expo says no device holds (`DeviceNotRegistered`) is
//     dropped;
//   · the catch-up: when a device registers (consumer-push-register), each
//     domain's recent rows that are still news are offered again through the
//     same switch and the same claim (offerUnsentPushes), so an event that
//     happened before the device existed still arrives once;
//   · a row that reached one device is not sent again when a second device
//     registers.
//
// TEAM PUSHES (MESITA-6545) go to the members of a place's team, not to a
// guest about their own row: sendToMembers below. They are keyed by their own
// claim (SQL wallet_bid_team_push_claim, one per bid, place and stage), not by
// a Me › Notifications row, so they never show in the member's notification
// list and have no catch-up. The devices of every member are read in one
// query (membersDevices) before the claim, so a team with no device takes no
// try; their saved languages in one more (membersLanguages) once it is taken.
//
// MESITA WALLET (MESITA-8062, MESITA-8153): a guest's Mesita Wallet installs get
// a push only while the `wallet_push` flag is on, only about one of the guest's
// own places (guest_own_places), and never one about a bid, a place's team or a
// guarantor (./wallet-push.ts). That is settled before the claim, so a notice
// only Mesita Wallet would refuse uses up no try. Expo takes one app per
// request, so each app's devices go in their own.
//
// The payload is what the domain's message says. Its `data` never includes
// an amount, a token or a link; an amount a sentence names is moneyLabel's
// text, with its currency. A failed send never throws into the work that
// already committed.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readGuestLocale, readGuestLocales } from "../consumers/consumer-doc.ts";
import { deleteDeadPushTokens } from "../consumers/push-tokens.ts";
import { flagOn } from "../core/flags.ts";
import { type PushEventType, readPushSwitches, pushAllowed, type PushSwitches } from "./policy.ts";
import { walletMayHear } from "./wallet-push.ts";
import { pickPushLocale, type PushLocale } from "./push-text.ts";

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";
const TRIES = 3;

export type PushMessage = {
  title: string;
  body: string;
  /** For the app to read; never shown. Short words only. */
  data: Record<string, string>;
};

export type Post = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** How a send went: `sent` when Expo took the push for at least one device;
 *  `dead` holds the tokens Expo says no device holds any more. */
export type Delivery = { sent: boolean; dead: string[] };

/** Expo's answer to a 200: `{ data: [ticket, …] }`, one ticket per message in
 *  the order sent. A ticket is `{ status: "ok" }` or `{ status: "error",
 *  details: { error: "DeviceNotRegistered" | … } }`. Null when the body is not
 *  that: an answer with no tickets is no answer. */
function readTickets(body: unknown, tokens: string[]): Delivery | null {
  const data = body && typeof body === "object" ? (body as { data?: unknown }).data : null;
  if (!Array.isArray(data) || data.length === 0) return null;
  const delivery: Delivery = { sent: false, dead: [] };
  data.forEach((ticket, index) => {
    const t = (ticket && typeof ticket === "object" ? ticket : {}) as { status?: unknown; details?: unknown };
    if (t.status === "ok") delivery.sent = true;
    const details = (t.details && typeof t.details === "object" ? t.details : {}) as { error?: unknown };
    if (t.status === "error" && details.error === "DeviceNotRegistered" && tokens[index]) {
      delivery.dead.push(tokens[index]);
    }
  });
  return delivery;
}

/** One device's copy of a push: its token and the message in its language. */
type DevicePush = { token: string; message: PushMessage };

/** Three tries of the same body, until Expo answers with its tickets. The
 *  tickets are the answer: when none is `ok` nothing was sent, and the same
 *  body is not offered again in this send. One request carries every
 *  device's message, each in its own language. The response is not logged. */
export async function deliverPush(pushes: DevicePush[], post: Post): Promise<Delivery> {
  const live = pushes.filter((push) => push.token.length > 0);
  if (live.length === 0) return { sent: false, dead: [] };
  const tokens = live.map((push) => push.token);
  const body = JSON.stringify(live.map(({ token, message }) => ({
    to: token,
    title: message.title,
    body: message.body,
    data: message.data,
  })));
  for (let attempt = 0; attempt < TRIES; attempt++) {
    try {
      const res = await post(EXPO_PUSH, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
      });
      if (res.ok) {
        const delivery = readTickets(await res.json(), tokens);
        if (delivery) return delivery;
      }
    } catch {
      // The next try uses the same body. The error is not logged: it can echo a token.
    }
  }
  return { sent: false, dead: [] };
}

/** Expo gets ten seconds per request, so three tries end well inside the two
 *  minutes a claim is held (consumer_push_event_claim). */
export const expoPost: Post = async (url, init) => {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
  return { ok: res.ok, json: () => res.json() };
};

/** One push: the phone's copy of one Me › Notifications row. */
export type PushEvent = {
  /** consumer_notifications.id: the key of the send. */
  notificationId: string;
  consumerId: string;
  /** Its switch (policy.ts). */
  eventType: PushEventType;
  /** What the event is about: a reservation's id, a purchase's id. */
  subjectId: string;
  /** The message in one language (./push-text.ts). */
  message: (locale: PushLocale) => PushMessage;
};

/** One of the guest's devices: its token and the language it registered
 *  with, as stored (a code, or null). */
export type GuestDevice = { token: string; locale: string | null; wallet?: boolean };

type TokenRow = { token?: string | null; locale?: string | null; app?: string | null };

/** Whether a stored token is Mesita's own. The column still allows the name
 *  of an app that is gone ("mini", MESITA-8124): a row with that or any other
 *  name this file does not send to is sent nothing, a guest's push or a team's. */
const inMesita = (row: TokenRow): boolean => (row.app ?? "consumer") === "consumer";

/** The guest's devices in Mesita and in Mesita Wallet (MESITA-6834: a Mesita
 *  Business install gets no guest push); null when they could not be read. */
async function guestDevices(admin: SupabaseClient, consumerId: string): Promise<GuestDevice[] | null> {
  const tokens = await admin
    .from("consumer_push_tokens")
    .select("token, locale, app")
    .eq("consumer_id", consumerId);
  if (tokens.error) return null;
  return ((tokens.data ?? []) as TokenRow[])
    .filter((item) => inMesita(item) || item.app === "wallet")
    .map((item) => ({
      token: item.token ?? "",
      locale: typeof item.locale === "string" ? item.locale : null,
      ...(item.app === "wallet" ? { wallet: true } : {}),
    }))
    .filter((device) => device.token.length > 0);
}

/** The guest's saved language, as it bears on a push: null while the
 *  `guest_language` flag is off (every push English), when they never chose,
 *  or when the row could not be read (each device's own language then). */
export type Languages = { enabled: boolean; saved: string | null };

/** The guest's languages, read once and only when a claim was taken, so a
 *  push that does not go out reads nothing more. Never throws: a failed read
 *  is English (the flag) or each device's own language (the saved choice). */
function guestLanguages(admin: SupabaseClient, consumerId: string): () => Promise<Languages> {
  let read: Promise<Languages> | null = null;
  const languages = async (): Promise<Languages> => {
    try {
      if (!(await flagOn(admin, "guest_language"))) return { enabled: false, saved: null };
      const saved = await readGuestLocale(admin, consumerId);
      return { enabled: true, saved: saved.ok ? saved.locale : null };
    } catch {
      return { enabled: false, saved: null };
    }
  };
  return () => (read ??= languages());
}

/** Each device's copy, in its language: the saved choice, else the device's,
 *  else English (pickPushLocale). One message per language, built once. */
export function devicePushes(
  devices: GuestDevice[],
  languages: Languages,
  message: (locale: PushLocale) => PushMessage,
): DevicePush[] {
  const built = new Map<PushLocale, PushMessage>();
  return devices.map((device) => {
    const locale = languages.enabled ? pickPushLocale(languages.saved, device.locale) : "en";
    if (!built.has(locale)) built.set(locale, message(locale));
    return { token: device.token, message: built.get(locale)! };
  });
}

/** The devices this notice may reach: Mesita's, and Mesita Wallet's when that
 *  app may hear it. Its rule is read only for a guest who has it. */
async function devicesFor(admin: SupabaseClient, event: PushEvent, devices: GuestDevice[]): Promise<GuestDevice[]> {
  if (!devices.some((device) => device.wallet) || await walletMayHear(admin, event)) return devices;
  return devices.filter((device) => !device.wallet);
}

/** Take a try, send, and write down how it went. True when Expo took it for
 *  at least one device. The claim is the only gate: it answers false when the
 *  row was sent, is being sent by another caller right now, has used its
 *  three tries, or does not exist. */
async function sendClaimed(
  admin: SupabaseClient,
  event: PushEvent,
  devices: GuestDevice[],
  languages: () => Promise<Languages>,
  post: Post,
): Promise<boolean> {
  const claim = await admin.rpc("consumer_push_event_claim", {
    p_notification_id: event.notificationId,
    p_event_type: event.eventType,
    p_subject_id: event.subjectId,
  });
  if (claim.error || claim.data !== true) return false;

  const lang = await languages();
  // One request per app: Expo refuses a request that mixes two.
  const deliveries = await Promise.all([false, true].map((wallet) =>
    deliverPush(devicePushes(devices.filter((device) => (device.wallet === true) === wallet), lang, event.message), post)
  ));
  const sent = deliveries.some((delivery) => delivery.sent);
  const dead = deliveries.flatMap((delivery) => delivery.dead);
  // Sent: closed for good. Refused, by the request or by every ticket: the
  // claim is given back, so the next offer (a device registering) can take
  // the next try without waiting it out.
  const written = await admin.from("consumer_push_sends")
    .update(sent ? { sent_at: new Date().toISOString() } : { claimed_at: null })
    .eq("notification_id", event.notificationId);
  // A token no device holds is dropped, so the next send does not offer it
  // and a guest left with none uses up no more tries.
  if (dead.length > 0) {
    const dropped = await deleteDeadPushTokens(admin, event.consumerId, dead);
    if (dropped?.error) console.error("push: a dead token was not dropped", { error: dropped.error.message });
  }
  // A sent push whose sent_at was not written can go out once more when a
  // device registers after the claim is void: say so in the logs.
  if (written?.error) {
    console.error("push: the send was not written down", {
      notificationId: event.notificationId,
      eventType: event.eventType,
      subjectId: event.subjectId,
      sent,
      error: written.error.message,
    });
  }
  return sent;
}

/** Send after the notification row exists. A switch that is off, a guest with
 *  no device, a miss or a dead provider leave everything as it is: the claim
 *  is taken only when the switch is on and there is a token to offer to
 *  Expo, so neither uses up a try. Never throws. */
export async function sendPush(admin: SupabaseClient, event: PushEvent, post: Post = expoPost): Promise<void> {
  try {
    if (!(await pushAllowed(admin, event.eventType))) return;
    const devices = await guestDevices(admin, event.consumerId);
    if (!devices || devices.length === 0) return;
    const reached = await devicesFor(admin, event, devices);
    if (reached.length === 0) return;
    await sendClaimed(admin, event, reached, guestLanguages(admin, event.consumerId), post);
  } catch {
    console.error(`[push] ${event.eventType} ${event.subjectId} not sent`);
  }
}

// ── Pushes to a place's team (MESITA-6545) ───────────────────────────────────

/** Each member's devices, by consumer id. */
export type MemberDevices = Map<string, GuestDevice[]>;

/** Every member's devices in one read; a member with none is absent. Null
 *  when the read failed.
 *
 *  Mesita Business first (MESITA-6834): a member's business installs, and
 *  their Mesita installs only while they have no business install, so a
 *  Business phone that has not registered since the apps split still hears
 *  its team instead of nothing. */
export async function membersDevices(admin: SupabaseClient, consumerIds: string[]): Promise<MemberDevices | null> {
  const out: MemberDevices = new Map();
  const ids = [...new Set(consumerIds)].filter((id) => id.length > 0);
  if (ids.length === 0) return out;
  const { data, error } = await admin
    .from("consumer_push_tokens")
    .select("consumer_id, token, locale, app")
    .in("consumer_id", ids);
  if (error) return null;
  return pickTeamDevices((data ?? []) as (TokenRow & { consumer_id?: string | null })[]);
}

/** Per member, the business installs when there is one, else every Mesita
 *  install. Never a Mesita Wallet one: that app knows nothing of a team. */
function pickTeamDevices(rows: (TokenRow & { consumer_id?: string | null })[]): MemberDevices {
  const business: MemberDevices = new Map();
  const any: MemberDevices = new Map();
  for (const row of rows) {
    const token = row.token ?? "";
    if (!row.consumer_id || token.length === 0 || (row.app !== "business" && !inMesita(row))) continue;
    const device = { token, locale: typeof row.locale === "string" ? row.locale : null };
    for (const map of row.app === "business" ? [business, any] : [any]) {
      const list = map.get(row.consumer_id) ?? [];
      list.push(device);
      map.set(row.consumer_id, list);
    }
  }
  const out: MemberDevices = new Map();
  for (const [id, devices] of any) out.set(id, business.get(id) ?? devices);
  return out;
}

/** Every member's saved language in one read. `enabled` is the
 *  `guest_language` flag, read once by the caller: off, every push is
 *  English. A failed read is each device's own language. Never throws. */
export async function membersLanguages(
  admin: SupabaseClient,
  consumerIds: string[],
  enabled: boolean,
): Promise<Map<string, Languages>> {
  const out = new Map<string, Languages>();
  const ids = [...new Set(consumerIds)].filter((id) => id.length > 0);
  for (const id of ids) out.set(id, { enabled, saved: null });
  if (!enabled || ids.length === 0) return out;
  try {
    const read = await readGuestLocales(admin, ids);
    if (!read.ok) return out;
    for (const [id, locale] of read.locales) out.set(id, { enabled, saved: locale });
  } catch {
    // Each device's own language.
  }
  return out;
}

/** One push to several members of a place's team: each member's devices in
 *  that member's language, one Expo request for all, dead tokens dropped per
 *  member. `sent` when Expo took it for at least one device. The caller holds
 *  the claim and writes down how it went. Never throws. */
export async function sendToMembers(
  admin: SupabaseClient,
  devices: MemberDevices,
  languages: Map<string, Languages>,
  message: (locale: PushLocale) => PushMessage,
  post: Post = expoPost,
): Promise<{ sent: boolean }> {
  try {
    const owner = new Map<string, string>();
    const pushes: DevicePush[] = [];
    for (const [consumerId, list] of devices) {
      const lang = languages.get(consumerId) ?? { enabled: false, saved: null };
      for (const push of devicePushes(list, lang, message)) {
        owner.set(push.token, consumerId);
        pushes.push(push);
      }
    }
    const { sent, dead } = await deliverPush(pushes, post);
    const deadBy = new Map<string, string[]>();
    for (const token of dead) {
      const consumerId = owner.get(token);
      if (consumerId) deadBy.set(consumerId, [...(deadBy.get(consumerId) ?? []), token]);
    }
    for (const [consumerId, tokens] of deadBy) {
      const dropped = await deleteDeadPushTokens(admin, consumerId, tokens);
      if (dropped?.error) console.error("push: a dead token was not dropped", { error: dropped.error.message });
    }
    return { sent };
  } catch {
    console.error("[push] team push not sent");
    return { sent: false };
  }
}

// ── The catch-up for a device that just registered ───────────────────────────

/** How far back a newly registered device is caught up. An event older than
 *  this is news the guest has already met in the app. */
export const OFFER_WINDOW_HOURS = 24;
/** At most this many pushes per source are caught up at once, the newest. */
export const OFFER_MAX = 5;

/** A Me › Notifications row as the catch-up reads it. */
type StoredNotification = { id: string; payload: Record<string, unknown>; createdAt: string };

/** One domain's part of the catch-up: the kind of row it writes, and which of
 *  its recent rows are still news. */
export type CatchUpSource = {
  /** consumer_notifications.kind. */
  kind: string;
  /** From the guest's rows of this kind in the window, newest first: the
   *  pushes still owed, newest first, at most `max`. `allowed` is each event
   *  type's switch: a row whose switch is off is not news for the phone and
   *  must not take the place of one that is. Never throws. */
  pick(
    admin: SupabaseClient,
    consumerId: string,
    rows: StoredNotification[],
    now: Date,
    allowed: (eventType: PushEventType) => boolean,
    max: number,
  ): Promise<PushEvent[]>;
};

/** A device just registered: offer the guest the events they have not been
 *  pushed. The source is Me › Notifications itself, the rows of the last
 *  OFFER_WINDOW_HOURS; each source says which of its rows are still news.
 *  Each goes through the same claim as the event's own send, so what was
 *  already sent, is being sent, or is out of tries is skipped. Oldest first,
 *  so the phone stacks them in the order they happened. Answers how many
 *  pushes went out. Never throws. */
export async function offerUnsentPushes(
  admin: SupabaseClient,
  consumerId: string,
  sources: CatchUpSource[],
  post: Post = expoPost,
  now: Date = new Date(),
): Promise<number> {
  try {
    const devices = await guestDevices(admin, consumerId);
    if (!devices || devices.length === 0) return 0;
    // Read once for the whole catch-up.
    const languages = guestLanguages(admin, consumerId);
    const switches: PushSwitches = await readPushSwitches(admin);
    const allowed = (eventType: PushEventType) => switches[eventType] === true;

    const since = new Date(now.getTime() - OFFER_WINDOW_HOURS * 3_600_000).toISOString();
    const owed: { event: PushEvent; at: string }[] = [];
    for (const source of sources) {
      const rows = await admin
        .from("consumer_notifications")
        .select("id, payload, created_at")
        .eq("consumer_id", consumerId)
        .eq("kind", source.kind)
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(50);
      if (rows.error) continue;
      const stored: StoredNotification[] = [];
      const at = new Map<string, string>();
      for (const row of (rows.data ?? []) as { id?: unknown; payload?: unknown; created_at?: unknown }[]) {
        const id = typeof row.id === "string" ? row.id : "";
        const createdAt = typeof row.created_at === "string" ? row.created_at : "";
        const payload = (row.payload && typeof row.payload === "object" ? row.payload : {}) as Record<string, unknown>;
        stored.push({ id, payload, createdAt });
        if (id) at.set(id, createdAt);
      }
      const events = await source.pick(admin, consumerId, stored, now, allowed, OFFER_MAX);
      for (const event of events.slice(0, OFFER_MAX)) {
        if (!allowed(event.eventType)) continue;
        owed.push({ event, at: at.get(event.notificationId) ?? "" });
      }
    }

    owed.sort((a, b) => a.at.localeCompare(b.at));
    let sent = 0;
    for (const { event } of owed) {
      // A token dropped by an earlier send in this loop is still in `devices`;
      // Expo answers the same for it and the delete is a no-op.
      const reached = await devicesFor(admin, event, devices);
      if (reached.length > 0 && await sendClaimed(admin, event, reached, languages, post)) sent += 1;
    }
    return sent;
  } catch {
    console.error("[push] catch-up for a new device failed");
    return 0;
  }
}
