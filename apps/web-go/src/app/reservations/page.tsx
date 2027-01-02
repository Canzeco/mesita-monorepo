import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { Closed } from "@/components/Closed";
import { PlaceHead } from "@/components/PlaceHead";
import { Message } from "@/components/reservations/Message";
import { Name } from "@/components/reservations/Name";
import { Send } from "@/components/reservations/Send";
import { Code, Phone } from "@/components/reservations/SignIn";
import { When } from "@/components/reservations/When";
import { openDoors } from "@/lib/doors";
import { readCodeSent, readDraft } from "@/lib/draft";
import { callFunction } from "@/lib/functions";
import { pageLanguage } from "@/lib/page-language";
import { phoneCountries } from "@/lib/phone-countries";
import { readPlace } from "@/lib/place";
import { readSession, type Session } from "@/lib/session";
import { bookingDays, clock, dayChip, dayLine } from "@/lib/slots";

type Query = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** A table asked for with no app (docs/future/go-reservations.md), one step an
 *  address: when, name, phone, code, send. A step whose earlier ones are not
 *  done goes back to the first that is missing. */
export default async function ReservationsPage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const asked = one(query.place);
  const [open, place, language] = await Promise.all([openDoors(), asked && asked.length <= 200 ? readPlace(asked) : null, pageLanguage()]);
  if (!open.has("reservations")) return <Closed />;
  if (!asked) return <Message name="choose" />;
  if (!place) return <Closed wrong />;
  if (!place.reservable) return <Message name="off" head={<PlaceHead place={place} />} />;

  const at = (step: string) => `/reservations?place=${place.id}&step=${step}`;
  const step = one(query.step);
  const draft = await readDraft(place.id);
  if (!draft || !["name", "phone", "code", "send"].includes(step)) {
    const days = bookingDays(place.hours, place.timezone).map((d) => ({
      iso: d.iso,
      ...dayChip(d.iso, language),
      label: dayLine(d.iso, language),
      times: d.times.map((time) => ({ time, label: clock(time) })),
    }));
    return <When head={<PlaceHead place={place} />} placeId={place.id} days={days} chosen={draft} />;
  }

  // Past the first step the place is its name: the field comes first.
  const head = <PlaceHead place={{ ...place, photo: null }} />;
  if (step === "name") return <Name head={head} placeId={place.id} first={draft.first} last={draft.last} />;
  if (!draft.first || !draft.last) redirect(at("name"));

  const session = await readSession();
  if (step === "send") {
    if (!session) redirect(at("phone"));
    const month = await readMonth(session);
    return (
      <Send
        head={head}
        place={place}
        request={draft.request}
        when={`${dayLine(draft.date, language)}, ${clock(draft.time)}`}
        time={clock(draft.time)}
        people={draft.people}
        tableName={`${draft.first} ${draft.last}`}
        person={session.name}
        {...month}
      />
    );
  }
  if (session) redirect(at("send"));
  if (step === "code") {
    const sent = await readCodeSent();
    if (!sent) redirect(at("phone"));
    return <Code head={head} to={{ place: place.id }} phone={sent.phone} change={at("phone")} />;
  }
  return <Phone head={head} to={{ place: place.id }} countries={phoneCountries(language)} country={await visitorCountry()} />;
}

/** The month's requests, said before the last button. A read that fails says
 *  nothing: the server still counts. */
async function readMonth(session: Session): Promise<{ spent: number | null; test: boolean }> {
  const plan = await callFunction<{ cap?: unknown; used?: unknown; cap_lifted?: unknown; test_call?: unknown }>("consumer-plan-get", {}, { access: session.access, timeoutMs: 4_000 });
  if (!plan.ok) return { spent: null, test: false };
  const { cap, used, cap_lifted: lifted, test_call: test } = plan.data;
  const full = lifted === false && typeof cap === "number" && typeof used === "number" && used >= cap;
  return { spent: full ? cap : null, test: test === true };
}

async function visitorCountry(): Promise<string> {
  const code = (await headers()).get("x-vercel-ip-country") ?? "";
  return phoneCountries("en").some((c) => c.code === code) ? code : "MX";
}
