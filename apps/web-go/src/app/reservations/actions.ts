"use server";

import { randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { otpLine, parsePhone } from "@mesita/place-profile/lib/phone-sign-in";
import { placeInstantIso } from "@mesita/place-profile/lib/place-time";
import { dropDraft, keepCodeSent, keepDraft, readCodeSent, readDraft } from "@/lib/draft";
import { type Answer, callFunction } from "@/lib/functions";
import { isHuman } from "@/lib/human";
import { pageLanguage } from "@/lib/page-language";
import { phoneCountry } from "@/lib/phone-countries";
import { isPlaceId, readPlace } from "@/lib/place";
import { endSession, readSession, SESSION_COOKIE, SESSION_MS, sessionCookie, cookieRules, verifyCode } from "@/lib/session";
import { bookingDays } from "@/lib/slots";
import { CODE_DIGITS, type Refusal } from "@/lib/refusal";

// The forms of the Reservations door (docs/future/go-reservations.md). Each
// checks what it got, keeps it, and goes to the next step's own address, so
// Back works. Only `requestTable` asks the server for a table.

const refuse = (key: string, more: Omit<NonNullable<Refusal>, "key" | "at"> = {}): NonNullable<Refusal> => ({ key, ...more, at: Date.now() });
const word = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};
const step = (placeId: string, name: string) => `/reservations?place=${placeId}&step=${name}`;
/** Vercel writes x-real-ip itself; what a visitor sends in it never arrives. */
const visitor = async () => (await headers()).get("x-real-ip");

const RESEND_MS = 60_000;

// ── 1. Day, time and people ──────────────────────────────────────────────

export async function chooseWhen(_before: Refusal, form: FormData): Promise<Refusal> {
  const placeId = word(form, "place");
  if (!isPlaceId(placeId)) return refuse("reservations.refused.failed");
  const place = await readPlace(placeId).catch(() => null);
  if (!place) return refuse("reservations.refused.failed");
  const [date, time, people] = [word(form, "date"), word(form, "time"), Number(word(form, "people"))];
  const day = bookingDays(place.hours, place.timezone).find((d) => d.iso === date);
  if (!day || day.times.length === 0) return refuse("reservations.when.needDay", { field: "date" });
  if (!day.times.includes(time)) return refuse("reservations.when.needTime", { field: "time" });
  if (!Number.isInteger(people) || people < 1 || people > 10) return refuse("reservations.when.needPeople", { field: "people" });

  const before = await readDraft(placeId);
  const same = before?.date === date && before.time === time && before.people === people;
  await keepDraft({ place: placeId, date, time, people, request: same ? before.request : randomUUID(), first: before?.first ?? "", last: before?.last ?? "" });
  redirect(step(placeId, "name"));
}

// ── 2. First and last name ───────────────────────────────────────────────

export async function chooseName(_before: Refusal, form: FormData): Promise<Refusal> {
  const placeId = word(form, "place");
  const draft = isPlaceId(placeId) ? await readDraft(placeId) : null;
  if (!draft) return refuse("reservations.refused.lost");
  const [first, last] = [word(form, "first").slice(0, 60), word(form, "last").slice(0, 60)];
  if (!first) return refuse("reservations.name.needFirst", { field: "first" });
  if (!last) return refuse("reservations.name.needLast", { field: "last" });
  await keepDraft({ ...draft, first, last });
  redirect(step(placeId, (await readSession()) ? "send" : "phone"));
}

// ── 3. Who you are: the phone and its code ───────────────────────────────
//
// The same two forms sign someone in to a request's own page: `table` is its
// id, `place` the place of a request being made.

function signInPaths(form: FormData): { phone: string; code: string; done: string } | null {
  const table = word(form, "table");
  if (isPlaceId(table)) return { phone: `/reservations/${table}`, code: `/reservations/${table}?step=code`, done: `/reservations/${table}` };
  const place = word(form, "place");
  return isPlaceId(place) ? { phone: step(place, "phone"), code: step(place, "code"), done: step(place, "send") } : null;
}

async function textCode(phone: string): Promise<Refusal> {
  const sent = await readCodeSent();
  const wait = sent?.phone === phone ? Math.ceil((sent.at + RESEND_MS - Date.now()) / 1000) : 0;
  if (wait > 0) return refuse("signIn.otp.holdOnSeconds", { values: { seconds: wait }, field: "phone" });
  if (!(await isHuman())) return refuse("reservations.refused.robot");
  const answer = await callFunction("consumer-go-code-send", { phone }, { visitor: await visitor(), timeoutMs: 15_000 });
  if (answer.ok) {
    await keepCodeSent({ phone, at: Date.now() });
    return null;
  }
  if (answer.code === "closed") return refuse("reservations.refused.closed");
  if (answer.code === "go_limit") return refuse("reservations.refused.codes", { field: "phone" });
  const line = otpLine({ message: answer.message, code: answer.code, status: answer.status }, CODE_DIGITS);
  return refuse(line.key, { values: line.values, fallback: line.fallback, field: "phone" });
}

export async function sendCode(_before: Refusal, form: FormData): Promise<Refusal> {
  const paths = signInPaths(form);
  const country = phoneCountry(word(form, "country"), await pageLanguage());
  if (!paths || !country) return refuse("reservations.refused.failed");
  const phone = parsePhone(country, word(form, "phone"));
  if (!phone.ok) return refuse(`signIn.phone.${phone.code}`, { values: phone.values, field: "phone" });
  const refused = await textCode(phone.e164);
  if (refused) return refused;
  redirect(paths.code);
}

/** The code's one form: its main button checks it, "Text it again" asks anew. */
export async function checkCode(_before: Refusal, form: FormData): Promise<Refusal> {
  const paths = signInPaths(form);
  if (!paths) return refuse("reservations.refused.failed");
  const sent = await readCodeSent();
  if (!sent) redirect(paths.phone);
  if (word(form, "again")) return (await textCode(sent.phone)) ?? refuse("signIn.sent", { values: { digits: CODE_DIGITS } });

  const code = word(form, "code").replace(/\D/g, "");
  if (code.length !== CODE_DIGITS) return refuse("signIn.otp.wrongCode", { values: { digits: CODE_DIGITS }, field: "code" });
  if (!(await isHuman())) return refuse("reservations.refused.robot");
  const auth = await verifyCode(sent.phone, code);
  if (!auth.ok) {
    const line = otpLine(auth, CODE_DIGITS);
    return refuse(line.key, { values: line.values, fallback: line.fallback, field: "code" });
  }
  // Auth knows the number; this makes its Mesita account on a first visit.
  const account = await callFunction<{ consumer?: { full_name?: unknown } | null }>("consumer-phone-signin", {}, { access: auth.access });
  if (!account.ok) return refuse(account.code === "account_deleted" ? "reservations.refused.accountClosed" : "signIn.otp.generic");
  const full = account.data.consumer?.full_name;
  const name = typeof full === "string" && full.trim() ? full.trim().slice(0, 120) : sent.phone;
  (await cookies()).set(...sessionCookie({ access: auth.access, refresh: auth.refresh, until: Date.now() + SESSION_MS, name }));
  await keepCodeSent(null);
  redirect(paths.done);
}

/** "Not you?": Go forgets the person, and keeps what they chose. */
export async function forgetMe(form: FormData): Promise<void> {
  const session = await readSession();
  if (session) await endSession(session);
  await signOut();
  await keepCodeSent(null);
  redirect(signInPaths(form)?.phone ?? "/reservations");
}

async function signOut(): Promise<void> {
  (await cookies()).set(SESSION_COOKIE, "", cookieRules(0));
}

// ── 4. The request ───────────────────────────────────────────────────────

const REFUSALS: Readonly<Record<string, string>> = {
  closed: "closed",
  go_limit: "busy",
  reservation_limit_reached: "month",
  reservations_off: "off",
  profile_not_ready: "off",
  place_not_found: "off",
  place_closed: "time",
  account_deleted: "accountClosed",
};

export async function requestTable(_before: Refusal, form: FormData): Promise<Refusal> {
  const placeId = word(form, "place");
  if (!isPlaceId(placeId)) return refuse("reservations.refused.failed");
  const [draft, session] = [await readDraft(placeId), await readSession()];
  if (!draft?.first || !draft.last) return refuse("reservations.refused.lost");
  // Changed in another tab: nothing is asked that this page did not show.
  if (word(form, "request") !== draft.request) return refuse("reservations.refused.changed");
  if (!session) redirect(step(placeId, "phone"));
  if (!(await isHuman())) return refuse("reservations.refused.robot");
  const place = await readPlace(placeId).catch(() => null);
  if (!place) return refuse("reservations.refused.failed");

  const answer = await callFunction<{ reservation?: { id?: unknown } }>(
    "consumer-reservation-create",
    {
      project_id: placeId,
      reserved_at: placeInstantIso(draft.date, draft.time, place.timezone),
      party_size: draft.people,
      first_name: draft.first,
      last_name: draft.last,
      time_window_minutes: 30,
      request_id: draft.request,
    },
    { access: session.access, visitor: await visitor(), timeoutMs: 20_000 },
  );
  if (!answer.ok && answer.status === 401) {
    await signOut();
    redirect(step(placeId, "phone"));
  }
  // A 5xx that names a ticket made one all the same.
  const made = answer.ok ? answer.data.reservation?.id : answer.status >= 500 ? answer.body?.reservation_id : null;
  if (isPlaceId(made)) {
    await dropDraft();
    redirect(`/reservations/${made}`);
  }
  return answer.ok ? refuse("reservations.refused.unsure") : refusedRequest(answer);
}

function refusedRequest(answer: Extract<Answer<unknown>, { ok: false }>): Refusal {
  const there = answer.body?.reservation_id;
  if (answer.code === "already_reserved" && isPlaceId(there)) return refuse("reservations.refused.already", { link: `/reservations/${there}` });
  // No answer, or a broken one: the request may exist. Pressing again with the
  // same request asks for the same table, never a second one.
  if (answer.status === 0 || answer.status >= 500) return refuse("reservations.refused.unsure");
  return refuse(`reservations.refused.${REFUSALS[answer.code ?? ""] ?? (answer.status === 400 ? "time" : "failed")}`);
}

// ── The request's own page ───────────────────────────────────────────────

async function answerTable(form: FormData, name: "consumer-reservation-cancel" | "consumer-reservation-confirm", more: Record<string, string>): Promise<Refusal> {
  const id = word(form, "table");
  if (!isPlaceId(id)) return refuse("reservations.refused.failed");
  const session = await readSession();
  if (!session) redirect(`/reservations/${id}`);
  const answer = await callFunction(name, { reservation_id: id, ...more }, { access: session.access, timeoutMs: 20_000 });
  if (!answer.ok && answer.status === 401) await signOut();
  else if (!answer.ok && answer.code !== "already_confirmed") {
    return refuse(answer.code === "offers_gone" || answer.code === "change_not_open" ? "reservations.refused.gone" : "reservations.refused.failed");
  }
  redirect(`/reservations/${id}`);
}

export async function cancelTable(_before: Refusal, form: FormData): Promise<Refusal> {
  return await answerTable(form, "consumer-reservation-cancel", {});
}

/** Takes one of the times the place offered: "2027-01-09 21:00". */
export async function takeOffer(_before: Refusal, form: FormData): Promise<Refusal> {
  const [, date, time] = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})$/.exec(word(form, "offer")) ?? [];
  if (!date) return refuse("reservations.offer.need", { field: "offer" });
  return await answerTable(form, "consumer-reservation-confirm", { new_date: date, new_time: time });
}

export async function answerChange(_before: Refusal, form: FormData): Promise<Refusal> {
  return await answerTable(form, "consumer-reservation-confirm", { change: word(form, "answer") === "accept" ? "accept" : "decline" });
}
