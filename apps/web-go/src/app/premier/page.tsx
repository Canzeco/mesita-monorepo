import { cookies } from "next/headers";
import { Closed } from "@/components/Closed";
import { PlaceHead } from "@/components/PlaceHead";
import { PremierDone, PremierOver, PremierWaiting } from "@/components/premier/After";
import { PremierOffer } from "@/components/premier/Offer";
import { openDoors } from "@/lib/doors";
import { readPlace } from "@/lib/place";
import { isSession, PURCHASE_COOKIE, readPremier, sessionKept } from "@/lib/premier";

type Query = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** Premier for a place (docs/future/go-premier.md), one step at a time: what
 *  it gives, Stripe's page, done. The switch only closes the first step: a
 *  payment already made always gets its answer. */
export default async function PremierPage({ searchParams }: { searchParams: Query }) {
  const query = await searchParams;
  const asked = one(query.place);
  if (!asked || asked.length > 200) return <Closed wrong />;

  const [open, place] = await Promise.all([openDoors(), readPlace(asked)]);
  if (!place) return <Closed wrong />;

  const back = one(query.refill);
  const returned = isSession(back);
  const session = returned ? back : sessionKept((await cookies()).get(PURCHASE_COOKIE)?.value, place.id);
  if (!session && !open.has("premier")) return <Closed />;

  const view = await readPremier(place.id, session);
  const head = <PlaceHead place={place} />;
  // A payment nobody can ask about now may be paid: never offer another.
  if (!view) {
    if (!session) throw new Error("consumer-premier-anonymous-get failed");
    return <PremierWaiting head={head} />;
  }

  const purchase = view.purchase;
  const status = purchase?.status;
  if (status === "granted") return <PremierDone head={head} place={place} until={purchase?.endsAt ?? view.until} claimed={view.claimed} />;
  // Stripe sent them back paid, and the money's word is still on its way.
  if (status === "paid" || (status === "open" && returned)) return <PremierWaiting head={head} />;
  if (status === "refunded" || status === "refund_needed" || status === "disputed") return <PremierOver head={head} status={status} place={place} />;

  if (!open.has("premier")) return <Closed />;
  return (
    <PremierOffer
      head={head}
      place={place}
      view={view}
      minutes={view.busyUntil ? minutesUntil(view.busyUntil) : null}
      before={status === "open" || status === "expired" ? status : null}
    />
  );
}

function minutesUntil(iso: string): number {
  return Math.max(1, Math.ceil((Date.parse(iso) - Date.now()) / 60_000));
}
