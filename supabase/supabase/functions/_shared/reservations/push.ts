// A reservation push. Every outcome that writes a Me › Notifications row is
// pushed to the guest's devices, whatever consumer_notify says: an `app` guest
// has no other channel and a `call` guest can miss the ring (MESITA-5566).
// The payload is the place name and the reservation state. It never includes
// an amount, a token, or a link. A failed send does not throw into the
// reservation that already committed.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

import type { ReservationNotice } from "./reservation-notification.ts";

const EXPO_PUSH = "https://exp.host/--/api/v2/push/send";
const TRIES = 3;

export type PushMessage = {
  title: string;
  body: string;
  data: { place_name?: string; state: string };
};

// What the place did, in the guest's words: the sentences Me › Notifications
// shows (web-consumer components/consumer/notification-row.tsx), so the locked
// screen and the list say the same thing. English, the app's one active
// language; when the guest's language is stored, both read it from a catalog.
function outcomeSentence(outcome: string): string {
  switch (outcome) {
    case "confirmed":
      return "confirmed your table.";
    case "declined":
      return "couldn't take your table.";
    case "counter_offer":
      return "offered another time.";
    case "change_proposed":
      return "asked to change your table.";
    case "unreachable":
      return "didn't answer when Mesita called.";
    case "unresolved":
      return "didn't confirm your table yet.";
    case "place_cancelled":
      return "cancelled your table.";
    default:
      return "updated your reservation.";
  }
}

/** The locked-screen text: the place's name over what it did. The state word
 *  travels in `data` only, for the app to read. */
export function reservationPushMessage(placeName: string | null, outcome: string): PushMessage {
  const name = (placeName ?? "").trim().slice(0, 80);
  const data: PushMessage["data"] = { state: outcome.slice(0, 40) };
  if (name && name !== "(unnamed)") data.place_name = name;
  const sentence = outcomeSentence(outcome);
  return data.place_name
    ? { title: data.place_name, body: sentence[0].toUpperCase() + sentence.slice(1), data }
    : { title: "Mesita", body: `The place ${sentence}`, data };
}

export type Post = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string },
) => Promise<{ ok: boolean }>;

/** Three tries of the same body. The response is not logged. */
export async function deliverPush(tokens: string[], message: PushMessage, post: Post): Promise<boolean> {
  const live = tokens.filter((token) => token.length > 0);
  if (live.length === 0) return false;
  const body = JSON.stringify(live.map((to) => ({
    to,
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
      if (res.ok) return true;
    } catch {
      // The next try uses the same body. The error is not logged: it can echo a token.
    }
  }
  return false;
}

type TokenRow = { token?: string | null };
type SendRow = { attempts?: number | null; sent_at?: string | null };

const expoPost: Post = (url, init) => fetch(url, init);

/** Send after the reservation row exists. A miss or a dead provider leaves the
 *  reservation as it is. A guest with no device registered uses up no try: the
 *  send row is written only when there is a token to offer to Expo. */
export async function sendReservationPush(
  admin: SupabaseClient,
  n: ReservationNotice,
  post: Post = expoPost,
): Promise<void> {
  try {
    const prior = await admin
      .from("consumer_push_sends")
      .select("attempts, sent_at")
      .eq("reservation_id", n.reservationId)
      .eq("outcome", n.outcome)
      .maybeSingle();
    const row = prior.data as SendRow | null;
    if (prior.error || row?.sent_at || (row?.attempts ?? 0) >= TRIES) return;

    const tokens = await admin
      .from("consumer_push_tokens")
      .select("token")
      .eq("consumer_id", n.consumerId);
    if (tokens.error) return;
    const list = ((tokens.data ?? []) as TokenRow[]).map((item) => item.token ?? "").filter((token) => token.length > 0);
    if (list.length === 0) return;

    const attempts = (row?.attempts ?? 0) + 1;
    const saved = await admin.from("consumer_push_sends").upsert(
      { reservation_id: n.reservationId, outcome: n.outcome, attempts },
      { onConflict: "reservation_id,outcome" },
    );
    if (saved.error) return;

    const sent = await deliverPush(list, reservationPushMessage(n.placeName, n.outcome), post);
    if (!sent) return;
    await admin.from("consumer_push_sends").update({ sent_at: new Date().toISOString() })
      .eq("reservation_id", n.reservationId)
      .eq("outcome", n.outcome);
  } catch {
    console.error(`[push] ${n.reservationId} not sent`);
  }
}
