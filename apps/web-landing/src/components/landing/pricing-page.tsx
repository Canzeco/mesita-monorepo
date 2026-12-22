import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Footer } from "@/components/landing/footer";
import { Nav } from "@/components/landing/nav";
import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import type { AppLanguage } from "@/i18n/language";
import { usd, usdMonthly, type PlatformPriceKey } from "@/lib/platform-prices";

// /pricing (MESITA-6470; one Premier, MESITA-6696): Standard and
// Premier in en and es-MX, and the rules a buyer must read before
// paying. Every line says what the code does TODAY (docs/premier/, docs/pricing/):
// Premier is a one-time year that never renews by itself, and anyone may pay
// for any place's Premier, claimed or not (MESITA-6931). The yearly
// subscription and the claim-gated upgrade are removed (MESITA-7304).
//
// Plain-language outcomes only: "shows up higher / highest", never a
// multiplier or a score (MESITA-6389). Prices are US dollars, placeholders
// until the currency question is answered (lib/platform-prices.ts).

/** The Discovery Docs line Premier's ordering rests on (the repo is public). */
const PREMIER_ORDER_DOC =
  "https://github.com/Canzeco/mesita-monorepo/blob/main/docs/premier/overview.md#what-it-buys";

type Plan = { key: PlatformPriceKey; name: string; per: string; what: string };

type Words = {
  title: string;
  lede: string;
  /** The lede while Premier is off (MESITA-7724). */
  ledeNoPremier: string;
  currency: string;
  plan: string;
  price: string;
  what: string;
  plans: Plan[];
  premierTitle: string;
  term: string;
  noCancel: string;
  order: string;
  orderLink: string;
  controlTitle: string;
  addNotOwner: string;
  payNotControl: string;
  whoPays: string;
  claim: string;
  open: string;
  back: string;
};

const EN: Words = {
  title: "Plans and prices",
  lede: "Claiming your place on Mesita is free. You pay only to add a place Mesita does not list yet, or to show a place higher with Premier.",
  ledeNoPremier:
    "Claiming your place on Mesita is free. You pay only to add a place Mesita does not list yet.",
  currency: "Prices are in US dollars, paid by card.",
  plan: "Plan",
  price: "Price",
  what: "What you get",
  plans: [
    {
      key: "place_create_cents",
      name: "Add a place",
      per: "one time",
      what: "Adds a place Mesita does not list yet. It shows up as usual.",
    },
    {
      key: "premier_pro_cents",
      name: "Premier",
      per: "a year",
      what: `Shows up higher on Home and the Map, with a Premier tag. ${usdMonthly("premier_pro_cents")} a month, charged yearly.`,
    },
  ],
  premierTitle: "How Premier works",
  term: "Premier is paid one year at a time. It does not renew by itself: when the year ends, Premier stops until someone buys another year.",
  noCancel:
    "There is no cancelling or downgrading in the middle of a year: a plan runs to the end of the year it was paid for.",
  order:
    "Premier only changes the order places show in. It moves a place up and never hides another one.",
  orderLink: "How discovery ranks places",
  controlTitle: "Paying and owning are different",
  addNotOwner: "Adding a place does not make you its owner.",
  payNotControl:
    "Paying never gives control of a place. Only a verified claim does, and claiming is free.",
  whoPays:
    "Anyone can pay for any place's Premier, claimed or not, with no account on mesita.ai.",
  claim: "Claim your place",
  open: "Open Mesita",
  back: "Back to the home page",
};

const ES: Words = {
  title: "Planes y precios",
  lede: "Reclamar tu lugar en Mesita es gratis. Solo pagas por agregar un lugar que Mesita todavía no tiene, o por mostrar un lugar más arriba con Premier.",
  ledeNoPremier:
    "Reclamar tu lugar en Mesita es gratis. Solo pagas por agregar un lugar que Mesita todavía no tiene.",
  currency:
    "Los precios están en dólares estadounidenses y se pagan con tarjeta.",
  plan: "Plan",
  price: "Precio",
  what: "Qué recibes",
  plans: [
    {
      key: "place_create_cents",
      name: "Agregar un lugar",
      per: "un solo pago",
      what: "Agrega un lugar que Mesita todavía no tiene. Aparece como siempre.",
    },
    {
      key: "premier_pro_cents",
      name: "Premier",
      per: "al año",
      what: `Aparece más arriba en Home y en el mapa, con la etiqueta Premier. ${usdMonthly("premier_pro_cents", "es-MX")} al mes, cobrado al año.`,
    },
  ],
  premierTitle: "Cómo funciona Premier",
  term: "Premier se paga un año a la vez. No se renueva solo: cuando termina el año, Premier se detiene hasta que alguien compra otro año.",
  noCancel:
    "No se puede cancelar ni bajar de plan a mitad de año: un plan dura hasta el final del año que se pagó.",
  order:
    "Premier solo cambia el orden en que aparecen los lugares. Sube un lugar y nunca oculta otro.",
  orderLink: "Cómo ordena Mesita los lugares (en inglés)",
  controlTitle: "Pagar no es ser dueño",
  addNotOwner: "Agregar un lugar no te hace su dueño.",
  payNotControl:
    "Pagar nunca da el control de un lugar. Solo un reclamo verificado lo da, y reclamar es gratis.",
  whoPays:
    "Cualquiera puede pagar el Premier de cualquier lugar, reclamado o no, sin cuenta en mesita.ai.",
  claim: "Reclama tu lugar",
  open: "Abrir Mesita",
  back: "Volver al inicio",
};

export const PRICING_WORDS: Record<AppLanguage, Words> = {
  en: EN,
  "es-MX": ES,
};

const LOCALE: Record<AppLanguage, string> = {
  en: "en-US",
  "es-MX": "es-MX",
};

export function PricingPage({
  lang,
  premier = true,
}: {
  lang: AppLanguage;
  /** Off (Admin › Capabilities, MESITA-7724): nothing about Premier. */
  premier?: boolean;
}) {
  const w = PRICING_WORDS[lang];
  const plans = premier
    ? w.plans
    : w.plans.filter((plan) => plan.key !== "premier_pro_cents");
  return (
    <div lang={lang} className="bg-background min-h-screen">
      <Nav />
      <main id="main" className="scroll-mt-16">
        <article className="mx-auto flex w-full max-w-3xl flex-col gap-12 px-5 py-14 md:py-20">
          <header className="flex flex-col gap-4">
            <h1 className="font-display text-[34px]/[41px] font-semibold tracking-tight md:text-[44px]/[48px]">
              {w.title}
            </h1>
            <p className="text-muted-foreground text-[17px] leading-relaxed">
              {premier ? w.lede : w.ledeNoPremier}
            </p>
          </header>

          <div className="flex flex-col gap-3">
            <div className="border-border bg-card shadow-ds-card rounded-ds-xl overflow-hidden border">
              <table className="w-full text-left text-[15px]">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">{w.plan}</th>
                    <th scope="col">{w.price}</th>
                    <th scope="col">{w.what}</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {plans.map(({ key, name, per, what }) => (
                    <tr key={key} className="align-top">
                      <th
                        scope="row"
                        className="px-5 py-4 font-semibold md:px-8 md:whitespace-nowrap"
                      >
                        {name}
                        {/* On a phone the description sits under the name
                            (MESITA-4992). */}
                        <span className="text-muted-foreground mt-1 block text-[15px] leading-relaxed font-normal md:hidden">
                          {what}
                        </span>
                      </th>
                      <td className="px-5 py-4 text-right font-semibold whitespace-nowrap tabular-nums md:px-8 md:text-left">
                        {usd(key, LOCALE[lang])}
                        <span className="text-muted-foreground block text-[15px]/5 font-normal">
                          {per}
                        </span>
                      </td>
                      <td className="text-muted-foreground hidden px-5 py-4 leading-relaxed md:table-cell md:px-8">
                        {what}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-muted-foreground text-[15px]/5">{w.currency}</p>
          </div>

          {premier ? (
            <section className="flex flex-col gap-3">
              <h2 className="font-display text-[22px]/7 font-semibold tracking-tight">
                {w.premierTitle}
              </h2>
              <ul className="text-muted-foreground flex list-disc flex-col gap-2 pl-5 text-base leading-relaxed">
                <li>{w.term}</li>
                <li>{w.noCancel}</li>
                <li id="premier-order">
                  {w.order}{" "}
                  <a
                    href={PREMIER_ORDER_DOC}
                    className="text-foreground underline underline-offset-4"
                  >
                    {w.orderLink}
                  </a>
                </li>
              </ul>
            </section>
          ) : null}

          <section className="flex flex-col gap-3">
            <h2 className="font-display text-[22px]/7 font-semibold tracking-tight">
              {w.controlTitle}
            </h2>
            <ul className="text-muted-foreground flex list-disc flex-col gap-2 pl-5 text-base leading-relaxed">
              <li>{w.addNotOwner}</li>
              <li>{w.payNotControl}</li>
              {premier ? <li>{w.whoPays}</li> : null}
            </ul>
          </section>

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg" className="min-h-11 rounded-full">
              <a href={BUSINESS_URL}>
                {w.claim}
                <ArrowRight />
              </a>
            </Button>
            <Button
              asChild
              size="lg"
              variant="outline"
              className="bg-background/60 min-h-11 rounded-full"
            >
              <a href={CONSUMER_URL}>{w.open}</a>
            </Button>
          </div>

          <Link
            href="/"
            className="text-muted-foreground hover:text-foreground text-[15px]/5 transition"
          >
            {w.back}
          </Link>
        </article>
      </main>
      <Footer lang={lang === "es-MX" ? "es" : "en"} />
    </div>
  );
}
