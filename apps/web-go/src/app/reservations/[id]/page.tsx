import { redirect } from "next/navigation";
import { Closed } from "@/components/Closed";
import { AsPerson } from "@/components/reservations/AsPerson";
import { Message } from "@/components/reservations/Message";
import { Code, Phone } from "@/components/reservations/SignIn";
import { Status } from "@/components/reservations/Status";
import { readCodeSent } from "@/lib/draft";
import { pageLanguage } from "@/lib/page-language";
import { phoneCountries } from "@/lib/phone-countries";
import { isPlaceId } from "@/lib/place";
import { readSession } from "@/lib/session";
import { clock, dayLine } from "@/lib/slots";
import { readTable, whenLine } from "@/lib/table";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

/** One request's page: where it stands now. Opening it changes nothing. The
 *  door's switch does not close it: a request made always shows its answer. */
export default async function TablePage({ params, searchParams }: Props) {
  const { id } = await params;
  if (!isPlaceId(id)) return <Closed wrong />;
  const [session, language, query] = await Promise.all([readSession(), pageLanguage(), searchParams]);
  const answer = session ? await readTable(session, id, language) : null;

  if (!session || (answer && !answer.ok && answer.signedOut)) {
    const sent = query.step === "code" ? await readCodeSent() : null;
    if (query.step === "code" && !sent) redirect(`/reservations/${id}`);
    if (sent) return <Code head={null} to={{ table: id }} phone={sent.phone} change={`/reservations/${id}`} />;
    return <Phone head={null} to={{ table: id }} countries={phoneCountries(language)} country="MX" />;
  }
  if (!answer?.ok) throw new Error("consumer-reservations-list failed");
  const table = answer.table;
  if (!table) {
    return (
      <Message name="missing">
        <AsPerson name={session.name} to={{ table: id }} />
      </Message>
    );
  }
  const line = (iso: string) => whenLine(iso, table.timezone, language);
  return (
    <Status
      head={<p className="place-name">{table.placeName}</p>}
      table={table}
      person={session.name}
      lines={{
        when: line(table.at),
        offers: table.offers.map((o) => ({ value: `${o.date} ${o.time}`, label: `${dayLine(o.date, language)}, ${clock(o.time)}`, note: o.note })),
        until: table.until ? line(table.until) : null,
        change: table.change ? line(table.change.at) : null,
      }}
    />
  );
}
