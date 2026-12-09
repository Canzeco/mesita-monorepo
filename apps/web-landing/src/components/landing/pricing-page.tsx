import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Footer } from "@/components/landing/footer";
import { Nav } from "@/components/landing/nav";
import { BUSINESS_URL, CONSUMER_URL } from "@/components/landing/urls";
import type { AppLanguage } from "@/i18n/language";
import { usd, type PlatformPriceKey } from "@/lib/platform-prices";

// /pricing (MESITA-6470, pricing plan step 8): Standard, Premier Pro and
// Premier Max in en, es-MX and pt-BR, and the rules a buyer must read before
// paying. Every line says what the code does TODAY (Docs › Premier):
//
//   PREMIER_RENEWS     false while the `premier_subscriptions` flag is off
//                      (app_config.feature_flags, read 2026-12-09): Premier is
//                      a one-time year that does not renew. Turn it true in
//                      the same PR that turns the flag on (C18 / go-live).
//   UPGRADE_NEEDS_CLAIM false until the claim-gated upgrade lands
//                      (MESITA-6467): today any signed-in guest may pay for
//                      an unclaimed place's Premier, only the owner once
//                      it is claimed.
//
// Plain-language outcomes only: "shows up higher / highest", never a
// multiplier or a score (MESITA-6389). Prices are US dollars, placeholders
// until the currency question is answered (lib/platform-prices.ts).

export const PREMIER_RENEWS = false;
export const UPGRADE_NEEDS_CLAIM = false;

/** The Discovery Docs line Premier's ordering rests on (the repo is public). */
export const QUALITY_FLOORS_DOC =
  "https://github.com/Canzeco/mesita-monorepo/blob/main/docs/discovery/premier.md#what-it-buys";

type Plan = { key: PlatformPriceKey; name: string; per: string; what: string };

type Words = {
  title: string;
  lede: string;
  currency: string;
  plan: string;
  price: string;
  what: string;
  plans: Plan[];
  premierTitle: string;
  term: string;
  noCancel: string;
  floors: string;
  floorsLink: string;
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
  currency: "Prices are in US dollars, paid by card.",
  plan: "Plan",
  price: "Price",
  what: "What you get",
  plans: [
    {
      key: "place_create_cents",
      name: "Standard",
      per: "one time",
      what: "Adds a place Mesita does not list yet. It shows up as usual.",
    },
    {
      key: "premier_pro_cents",
      name: "Premier Pro",
      per: "a year",
      what: "Shows up higher on Home and the Map, marked Promoted.",
    },
    {
      key: "premier_max_cents",
      name: "Premier Max",
      per: "a year",
      what: "Shows up highest on Home and the Map, marked Promoted.",
    },
  ],
  premierTitle: "How Premier works",
  term: PREMIER_RENEWS
    ? "Premier is a yearly plan. It renews automatically every year until renewal is turned off."
    : "Premier is paid one year at a time. It does not renew by itself: when the year ends, Premier stops until someone buys another year.",
  noCancel:
    "There is no cancelling or downgrading in the middle of a year: a plan runs to the end of the year it was paid for.",
  floors:
    "Premier only re-orders places that already pass Mesita’s quality floors. It never shows a place the floors hide, and never hides one.",
  floorsLink: "How discovery ranks places",
  controlTitle: "Paying and owning are different",
  addNotOwner: "Adding a place does not make you its owner.",
  payNotControl:
    "Paying never gives control of a place. Only a verified claim does, and claiming is free.",
  whoPays: UPGRADE_NEEDS_CLAIM
    ? "To upgrade a place that is already on Mesita, claim it first."
    : "While nobody has claimed a place, any signed-in guest can pay for its Premier. Once it is claimed, only its owner can.",
  claim: "Claim your place",
  open: "Open Mesita",
  back: "Back to the home page",
};

const ES: Words = {
  title: "Planes y precios",
  lede: "Reclamar tu lugar en Mesita es gratis. Solo pagas por agregar un lugar que Mesita todavía no tiene, o por mostrar un lugar más arriba con Premier.",
  currency:
    "Los precios están en dólares estadounidenses y se pagan con tarjeta.",
  plan: "Plan",
  price: "Precio",
  what: "Qué recibes",
  plans: [
    {
      key: "place_create_cents",
      name: "Standard",
      per: "un solo pago",
      what: "Agrega un lugar que Mesita todavía no tiene. Aparece como siempre.",
    },
    {
      key: "premier_pro_cents",
      name: "Premier Pro",
      per: "al año",
      what: "Aparece más arriba en Home y en el mapa, marcado Promocionado.",
    },
    {
      key: "premier_max_cents",
      name: "Premier Max",
      per: "al año",
      what: "Aparece hasta arriba en Home y en el mapa, marcado Promocionado.",
    },
  ],
  premierTitle: "Cómo funciona Premier",
  term: PREMIER_RENEWS
    ? "Premier es un plan anual. Se renueva automáticamente cada año hasta que se apaga la renovación."
    : "Premier se paga un año a la vez. No se renueva solo: cuando termina el año, Premier se detiene hasta que alguien compra otro año.",
  noCancel:
    "No se puede cancelar ni bajar de plan a mitad de año: un plan dura hasta el final del año que se pagó.",
  floors:
    "Premier solo reordena lugares que ya pasan los mínimos de calidad de Mesita. Nunca muestra un lugar que esos mínimos ocultan, y nunca oculta uno.",
  floorsLink: "Cómo ordena Mesita los lugares (en inglés)",
  controlTitle: "Pagar no es ser dueño",
  addNotOwner: "Agregar un lugar no te hace su dueño.",
  payNotControl:
    "Pagar nunca da el control de un lugar. Solo un reclamo verificado lo da, y reclamar es gratis.",
  whoPays: UPGRADE_NEEDS_CLAIM
    ? "Para mejorar un lugar que ya está en Mesita, primero reclámalo."
    : "Mientras nadie haya reclamado un lugar, cualquier invitado con sesión puede pagar su Premier. Una vez reclamado, solo su dueño puede.",
  claim: "Reclama tu lugar",
  open: "Abrir Mesita",
  back: "Volver al inicio",
};

const PT: Words = {
  title: "Planos e preços",
  lede: "Reivindicar o seu lugar no Mesita é grátis. Você só paga para adicionar um lugar que o Mesita ainda não tem, ou para mostrar um lugar mais acima com o Premier.",
  currency: "Os preços estão em dólares americanos e são pagos com cartão.",
  plan: "Plano",
  price: "Preço",
  what: "O que você recebe",
  plans: [
    {
      key: "place_create_cents",
      name: "Standard",
      per: "pagamento único",
      what: "Adiciona um lugar que o Mesita ainda não tem. Aparece como sempre.",
    },
    {
      key: "premier_pro_cents",
      name: "Premier Pro",
      per: "por ano",
      what: "Aparece mais acima no Home e no mapa, marcado Promovido.",
    },
    {
      key: "premier_max_cents",
      name: "Premier Max",
      per: "por ano",
      what: "Aparece no topo no Home e no mapa, marcado Promovido.",
    },
  ],
  premierTitle: "Como o Premier funciona",
  term: PREMIER_RENEWS
    ? "O Premier é um plano anual. Ele renova automaticamente todo ano até a renovação ser desligada."
    : "O Premier é pago um ano por vez. Ele não renova sozinho: quando o ano acaba, o Premier para até alguém comprar outro ano.",
  noCancel:
    "Não dá para cancelar nem rebaixar o plano no meio do ano: um plano vai até o fim do ano que foi pago.",
  floors:
    "O Premier só reordena lugares que já passam pelos mínimos de qualidade do Mesita. Ele nunca mostra um lugar que esses mínimos escondem, e nunca esconde um.",
  floorsLink: "Como o Mesita ordena os lugares (em inglês)",
  controlTitle: "Pagar não é ser dono",
  addNotOwner: "Adicionar um lugar não faz de você o dono.",
  payNotControl:
    "Pagar nunca dá o controle de um lugar. Só uma reivindicação verificada dá, e reivindicar é grátis.",
  whoPays: UPGRADE_NEEDS_CLAIM
    ? "Para melhorar um lugar que já está no Mesita, reivindique-o primeiro."
    : "Enquanto ninguém tiver reivindicado um lugar, qualquer convidado com sessão pode pagar o Premier dele. Depois de reivindicado, só o dono pode.",
  claim: "Reivindique seu lugar",
  open: "Abrir o Mesita",
  back: "Voltar ao início",
};

export const PRICING_WORDS: Record<AppLanguage, Words> = {
  en: EN,
  "es-MX": ES,
  "pt-BR": PT,
};

const LOCALE: Record<AppLanguage, string> = {
  en: "en-US",
  "es-MX": "es-MX",
  "pt-BR": "pt-BR",
};

export function PricingPage({ lang }: { lang: AppLanguage }) {
  const w = PRICING_WORDS[lang];
  return (
    <div lang={lang} className="bg-background min-h-screen">
      <Nav />
      <main id="main" className="scroll-mt-16">
        <article className="mx-auto flex w-full max-w-3xl flex-col gap-12 px-5 py-14 md:py-20">
          <header className="flex flex-col gap-4">
            <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
              {w.title}
            </h1>
            <p className="text-muted-foreground text-lg leading-relaxed">
              {w.lede}
            </p>
          </header>

          <div className="flex flex-col gap-3">
            <div className="border-border bg-card shadow-elev overflow-hidden rounded-3xl border">
              <table className="w-full text-left text-[15px]">
                <thead className="sr-only">
                  <tr>
                    <th scope="col">{w.plan}</th>
                    <th scope="col">{w.price}</th>
                    <th scope="col">{w.what}</th>
                  </tr>
                </thead>
                <tbody className="divide-border divide-y">
                  {w.plans.map(({ key, name, per, what }) => (
                    <tr key={key} className="align-top">
                      <th
                        scope="row"
                        className="px-5 py-4 font-semibold md:px-7 md:whitespace-nowrap"
                      >
                        {name}
                        {/* On a phone the description sits under the name
                            (MESITA-4992). */}
                        <span className="text-muted-foreground mt-1 block text-sm leading-relaxed font-normal md:hidden">
                          {what}
                        </span>
                      </th>
                      <td className="px-5 py-4 text-right font-semibold whitespace-nowrap tabular-nums md:px-7 md:text-left">
                        {usd(key, LOCALE[lang])}
                        <span className="text-muted-foreground block text-sm font-normal">
                          {per}
                        </span>
                      </td>
                      <td className="text-muted-foreground hidden px-5 py-4 leading-relaxed md:table-cell md:px-7">
                        {what}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-muted-foreground text-sm">{w.currency}</p>
          </div>

          <section className="flex flex-col gap-3">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              {w.premierTitle}
            </h2>
            <ul className="text-muted-foreground flex list-disc flex-col gap-2 pl-5 text-base leading-relaxed">
              <li>{w.term}</li>
              <li>{w.noCancel}</li>
              <li id="quality-floors">
                {w.floors}{" "}
                <a
                  href={QUALITY_FLOORS_DOC}
                  className="text-foreground underline underline-offset-4"
                >
                  {w.floorsLink}
                </a>
              </li>
            </ul>
          </section>

          <section className="flex flex-col gap-3">
            <h2 className="font-display text-2xl font-semibold tracking-tight">
              {w.controlTitle}
            </h2>
            <ul className="text-muted-foreground flex list-disc flex-col gap-2 pl-5 text-base leading-relaxed">
              <li>{w.addNotOwner}</li>
              <li>{w.payNotControl}</li>
              <li>{w.whoPays}</li>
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
            className="text-muted-foreground hover:text-foreground text-sm transition"
          >
            {w.back}
          </Link>
        </article>
      </main>
      <Footer lang={lang === "es-MX" ? "es" : "en"} />
    </div>
  );
}
