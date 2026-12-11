import { OFFER_NUMBERS as N } from "@/lib/offer-numbers";
import { usd } from "@/lib/platform-prices";
import {
  BID,
  bidAmounts,
  GUEST_SOLUTIONS,
  MODULES,
  PLACE_SOLUTIONS,
  type Solution,
} from "@/components/landing/solutions";

// THE LANDING'S WORDS IN TWO LANGUAGES (MESITA-6456). `/` with GUEST_WEB off
// is the landing in English, as it always was; `/about` in the guest web
// reads the visitor's language, and Spanish (es-MX) has its own text here.
// Portuguese reads English: the page has no pt-BR text yet.
//
// The English is 🦚 Core's (MESITA-4994): change Core first, then the English
// here, then the Spanish beside it. Product and plan names stay English in
// both, as the glossary keeps them (assets/i18n/glossary.json): Small,
// Medium, Big, Premier, Pro, Max, Mesita One, Buy Credits, Gift Credits, the
// solution and module names. One exception: the solution Discount Credits
// reads Créditos con Descuento in Spanish (MESITA-6561).

export type LandingLang = "en" | "es";

/** The landing's language for an app language: es-* reads Spanish,
 *  anything else English. */
export function landingLang(locale: string | null | undefined): LandingLang {
  return (locale ?? "").toLowerCase().startsWith("es") ? "es" : "en";
}

const pesos = (mult: number) =>
  `MX$${(N.baseMxn * mult).toLocaleString("en-US")}`;

const GUEST_SOLUTIONS_ES: Solution[] = [
  {
    name: "Global Discovery",
    body: "Decide a dónde salir. Mesita tiene un catálogo de cada restaurante, café y bar de la ciudad, armado con fuentes públicas y al día, así que un lugar está ahí aunque no se haya registrado. Mira lo que está cerca o es popular, filtra por el tipo de lugar que buscas, usa el mapa o busca por nombre. Cada lugar tiene el mismo perfil: fotos, horarios, precios, reseñas de toda la web y lo que otros invitados cerca están viendo y dando me gusta. Los lugares que pagan por aparecer más arriba siempre dicen Promocionado.",
  },
  {
    name: "Reservations Agent",
    body: "Consigue mesa sin hacer la llamada. Da una fecha, una hora y cuántas personas, y el agente de voz de Mesita llama al lugar, pide la mesa y te avisa: confirmada, otras horas que ofreció el lugar o un no claro. Funciona con cualquier lugar que conteste el teléfono, así que el lugar no necesita software ni cuenta. Cada invitado tiene 3 solicitudes al mes gratis, y Mesita One sube eso a 10.",
  },
  {
    name: "Créditos con Descuento",
    body: `Paga por adelantado y come por menos. Hay tres formas. Buy Credits: compra crédito en un lugar que elijas y recibe crédito extra como bono; entre más compras de una vez, más grande el bono: Small ${pesos(N.smallMult)} (+${N.smallBonusBps / 100}%), Medium ${pesos(N.mediumMult)} (+${N.mediumBonusBps / 100}%) y Big ${pesos(N.bigMult)} (+${N.bigBonusBps / 100}%), igual en todos los lugares. El crédito paga la cuenta en ese lugar, poco a poco o todo de una vez, y nunca caduca. Lo que pagaste se puede usar de inmediato, y el bono llega 3 horas después, así que siempre paga una visita futura. Bid Credits: ofrece pagar por adelantado ${bidAmounts("o")} en dos o más lugares que elijas. El primer lugar que acepta recibe el pago, y tú recibes ese crédito más un bono que empieza en ${BID.start}, baja hasta ${BID.floor} en ${BID.fall} minutos y ahí se queda ${BID.hold} más. Si ningún lugar acepta en ${BID.minutes} minutos, no se cobra nada. Gift Credits: envía a un amigo parte de tu crédito en un lugar como un link. El primer invitado con sesión que lo abre toma el crédito y lo usa en la cuenta como cualquier otro; mientras nadie lo tome, puedes recuperarlo. Cada recompensa es crédito en ese lugar; no hay descuentos en la cuenta.`,
  },
];

const PLACE_SOLUTIONS_ES: Solution[] = [
  {
    name: "Place Discovery",
    body: "Llena más mesas, con invitados nuevos y con los que ya vinieron. El lugar está en el catálogo de Mesita desde el primer día y aparece cuando alguien cerca busca lo que ofrece. Reclamar el perfil es gratis, y Premier lo muestra más arriba, siempre con la etiqueta Promocionado. Los invitados que nunca levantarían el teléfono reservan con el agente, que llega al lugar como una llamada normal. El bono de cada compra por adelantado le da al invitado una razón para volver, o para mandar a un amigo con un regalo.",
  },
  {
    name: "Prepaid Sales",
    body: "Cobra antes de la comida. Los invitados, y sobre todo los clientes frecuentes, compran crédito para visitas futuras, y el dinero llega directo a la cuenta del lugar cuando compran. El lugar lo paga en comidas, a sus precios de menú, cuando esos invitados regresan. El bono crece con el tamaño de la compra, así que un cliente frecuente tiene una razón para pagar muchas visitas de una vez. Un invitado también puede hacer un bid: ofrece pagar por adelantado en los lugares que elige, y el primero en aceptar recibe el dinero. El lugar elige qué vouchers vender y si acepta bids, y Mesita limita cuánto crédito puede deber a la vez, así que nunca vende más de lo que puede servir. Sin banco, sin préstamo y sin ceder acciones.",
  },
];

const MODULES_ES: Solution[] = [
  {
    name: "Profile",
    body: "La página gratis del lugar en Mesita, armada por IA a partir de su ficha de Google, sus reseñas y otras fuentes públicas. El dueño la reclama y la edita; lo que edita se queda como lo dejó.",
  },
  {
    name: "Premier",
    body: `El plan de pago que muestra el lugar más arriba en Home y en el mapa, siempre marcado Promocionado: con Pro, a ${usd("premier_pro_cents", "es-MX")} al año, aparece más arriba, y con Max, a ${usd("premier_max_cents", "es-MX")} al año, aparece hasta arriba. Premier solo ordena; los invitados ven el lugar solo cuando coincide con lo que buscaron.`,
  },
  {
    name: "Reservations",
    body: "El agente de voz que llama al lugar. El dueño elige el número al que se marca o apaga las reservaciones.",
  },
  {
    name: "Payments",
    body: "La cuenta de Stripe propia del lugar y los pagos hechos con ella con tarjeta, Apple Pay y Google Pay. Los vouchers, las cuentas y el uso del crédito no pagan comisión de Mesita; un bid aceptado paga el 10%. El lugar paga la comisión de Stripe. El dinero va directo al lugar; Mesita nunca lo retiene.",
  },
  {
    name: "Credits",
    body: "El crédito que los invitados tienen en el lugar. Guarda el acuerdo de crédito, el saldo pendiente y el límite de cuánto crédito puede emitir el lugar.",
  },
  {
    name: "Vouchers",
    body: "Los productos que un invitado compra por adelantado, con las mismas tasas en todos los lugares, fijadas por Mesita. El lugar prende o apaga cada oferta.",
  },
  {
    name: "Checkout",
    body: "Cerrar la cuenta de una visita, guiado por el mesero. El invitado muestra un QR; el mesero lo escanea para abrir la cuenta, escribe el monto y la manda, y el invitado la confirma en la app. Primero paga el crédito del invitado, y lo que falta se paga en el lugar, en efectivo o en su propia terminal.",
  },
  {
    name: "Customers",
    body: "La lista de quién vino, cada cuándo y cuánto gastó. Es el registro de clientes del lugar.",
  },
];

const EN = {
  nav: {
    guests: "Guests",
    restaurants: "Restaurants",
    modules: "Modules",
    offers: "Offers",
    pricing: "Pricing",
  },
  cta: { claim: "Claim your place", open: "Open Mesita" },
  hero: {
    badge: "Launching in Monterrey",
    titleA: "The app for",
    titleB: "going out.",
    lede: "Guests use it to find a place, book a table, save by paying ahead, and give credit to friends. Restaurants use it to get discovered, bring guests back, and get paid before the meal.",
    catalog:
      "Mesita lists restaurants, cafés and bars in the city from public sources, so a place is listed before it signs up. Restaurants claim their profile for free, and can pay for Premier to rank higher. Paid placements are always labeled Promoted.",
    families: ["Restaurants", "Tacos", "Dinner"],
    openUntil: "Open until 2 am",
    table: "Table for 4 · Fri 9:00 pm",
    confirmed: "Confirmed by phone ✓",
    promoted: "Promoted",
    highest: "Shows up highest",
  },
  guests: {
    eyebrow: "Consumer Solutions",
    title: "Find a place, book a table, pay ahead, give credit.",
    count: (n: string) => `${n} things a guest gets from Mesita, all in one app.`,
  },
  places: {
    eyebrow: "Restaurant Solutions",
    title: "Your profile is already built. Claim it.",
    pitch:
      "Mesita is a growth partner for restaurants, bringing capital from diners who pay up front and tools that bring them back.",
    line: "Find your place, claim it, and turn on what you want. No sales call, no demo, no contract.",
  },
  modules: {
    eyebrow: "Restaurant Modules",
    title: (n: string) => `${n} modules, one console.`,
    line: "A solution is what the owner receives. A module is the product that delivers it.",
  },
  offers: {
    eyebrow: "Voucher Offers",
    title: (pay: string, get: string) => `Pay ${pay}. Get ${get}.`,
    line: (n: string) =>
      `${n} vouchers, the same at every place on Mesita. Use what you paid right away; the bonus lands 3 hours later.`,
    voucher: "Voucher",
    youPay: "You pay",
    youGet: "You get",
    bonus: "Bonus",
    get: (amount: string) => `Get ${amount}`,
    rules: [
      {
        title: "Use it now, the bonus in 3 hours.",
        body: "The guest can use what they paid right away; the bonus lands 3 hours later. A meal is shorter than that, so the bonus always pays for a return visit.",
      },
      {
        title: "All credit behaves the same.",
        body: "It spends only at that place, never expires, and can be sent to another guest. Transfers are free.",
      },
      {
        title: "The place is paid when the voucher sells.",
        body: "Minus Stripe’s card fee; Mesita takes no fee on vouchers. It stays in control through the credit limit in the Credits module.",
      },
    ],
  },
  pricing: {
    eyebrow: "Pricing",
    title: "Free to claim. Free to use.",
    line: "A restaurant pays only to rank higher, and a 10% fee on the bids it accepts. Vouchers carry no Mesita fee.",
    plan: "Plan",
    price: "Price",
    what: "What you get",
    more: "Every plan, and how Premier works",
    groups: [
      {
        who: "For restaurants",
        plans: [
          { name: "Free", price: "US$0", what: "Your profile, claimed and edited by you." },
          { name: "Pro", price: `${usd("premier_pro_cents")} a year`, what: "Shows up higher on Home and the Map, marked Promoted." },
          { name: "Max", price: `${usd("premier_max_cents")} a year`, what: "Shows up highest on Home and the Map, marked Promoted." },
          {
            name: "Payments fee",
            price: "10%",
            what: "Of every bid a place accepts. Vouchers, bills and spending credit carry no Mesita fee; the place pays Stripe’s fee.",
          },
        ],
      },
      {
        who: "For guests",
        plans: [
          { name: "Free", price: "US$0", what: "3 reservation requests a month." },
          { name: "Mesita One", price: "US$1 a month", what: "10 reservation requests a month." },
        ],
      },
    ],
  },
  close: {
    title: "One app for going out. One console for the place.",
    doors: [
      { who: "Run a place?", line: "Your profile is already on Mesita. Claim it for free." },
      { who: "Going out?", line: "Find a place, book a table, pay ahead and give credit to friends." },
    ],
  },
  footer: {
    tagline: "© Canzeco Inc · Launching in Monterrey",
    label: "Footer",
    plans: "Plans and prices",
    terms: "Terms",
    privacy: "Privacy",
  },
  solutions: { guests: GUEST_SOLUTIONS, places: PLACE_SOLUTIONS, modules: MODULES },
};

export type LandingWords = typeof EN;

const ES: LandingWords = {
  nav: {
    guests: "Invitados",
    restaurants: "Restaurantes",
    modules: "Módulos",
    offers: "Offers",
    pricing: "Precios",
  },
  cta: { claim: "Reclama tu lugar", open: "Abrir Mesita" },
  hero: {
    badge: "Llegando a Monterrey",
    titleA: "La app para",
    titleB: "salir.",
    lede: "Los invitados la usan para encontrar un lugar, reservar una mesa, ahorrar pagando por adelantado y regalar crédito a sus amigos. Los restaurantes la usan para que los descubran, hacer que los invitados regresen y cobrar antes de la comida.",
    catalog:
      "Mesita lista los restaurantes, cafés y bares de la ciudad a partir de fuentes públicas, así que un lugar aparece antes de registrarse. Los restaurantes reclaman su perfil gratis y pueden pagar Premier para aparecer más arriba. Los lugares pagados siempre dicen Promocionado.",
    families: ["Restaurants", "Tacos", "Dinner"],
    openUntil: "Abierto hasta las 2 am",
    table: "Mesa para 4 · vie 9:00 pm",
    confirmed: "Confirmada por teléfono ✓",
    promoted: "Promocionado",
    highest: "Aparece hasta arriba",
  },
  guests: {
    eyebrow: "Soluciones para invitados",
    title: "Encuentra un lugar, reserva una mesa, paga por adelantado, regala crédito.",
    count: (n: string) => `${n} cosas que un invitado recibe de Mesita, todas en una app.`,
  },
  places: {
    eyebrow: "Soluciones para restaurantes",
    title: "Tu perfil ya está hecho. Reclámalo.",
    pitch:
      "Mesita es un socio de crecimiento para restaurantes: capital de comensales que pagan por adelantado y herramientas que los hacen volver.",
    line: "Encuentra tu lugar, reclámalo y prende lo que quieras. Sin llamada de ventas, sin demo, sin contrato.",
  },
  modules: {
    eyebrow: "Módulos para restaurantes",
    title: (n: string) => `${n} módulos, una consola.`,
    line: "Una solución es lo que recibe el dueño. Un módulo es el producto que la entrega.",
  },
  offers: {
    eyebrow: "Ofertas de vouchers",
    title: (pay: string, get: string) => `Paga ${pay}. Recibe ${get}.`,
    line: (n: string) =>
      `${n} vouchers, iguales en todos los lugares de Mesita. Usa lo que pagaste de inmediato; el bono llega 3 horas después.`,
    voucher: "Voucher",
    youPay: "Pagas",
    youGet: "Recibes",
    bonus: "Bono",
    get: (amount: string) => `Recibes ${amount}`,
    rules: [
      {
        title: "Úsalo ya, el bono en 3 horas.",
        body: "El invitado puede usar lo que pagó de inmediato; el bono llega 3 horas después. Una comida dura menos que eso, así que el bono siempre paga una visita de regreso.",
      },
      {
        title: "Todo el crédito funciona igual.",
        body: "Solo se usa en ese lugar, nunca caduca y se puede enviar a otro invitado. Las transferencias son gratis.",
      },
      {
        title: "El lugar cobra cuando se vende el voucher.",
        body: "Menos la comisión de la tarjeta de Stripe; Mesita no cobra comisión en vouchers. Mantiene el control con el límite de crédito del módulo Credits.",
      },
    ],
  },
  pricing: {
    eyebrow: "Precios",
    title: "Gratis para reclamar. Gratis para usar.",
    line: "Un restaurante solo paga por aparecer más arriba, y una comisión de 10% en los bids que acepta. Los vouchers no pagan comisión de Mesita.",
    plan: "Plan",
    price: "Precio",
    what: "Qué recibes",
    more: "Todos los planes y cómo funciona Premier",
    groups: [
      {
        who: "Para restaurantes",
        plans: [
          { name: "Free", price: "US$0", what: "Tu perfil, reclamado y editado por ti." },
          { name: "Pro", price: `${usd("premier_pro_cents", "es-MX")} al año`, what: "Aparece más arriba en Home y en el mapa, marcado Promocionado." },
          { name: "Max", price: `${usd("premier_max_cents", "es-MX")} al año`, what: "Aparece hasta arriba en Home y en el mapa, marcado Promocionado." },
          {
            name: "Comisión de Payments",
            price: "10%",
            what: "De cada bid que acepta un lugar. Los vouchers, las cuentas y el uso del crédito no pagan comisión de Mesita; el lugar paga la de Stripe.",
          },
        ],
      },
      {
        who: "Para invitados",
        plans: [
          { name: "Free", price: "US$0", what: "3 solicitudes de reservación al mes." },
          { name: "Mesita One", price: "US$1 al mes", what: "10 solicitudes de reservación al mes." },
        ],
      },
    ],
  },
  close: {
    title: "Una app para salir. Una consola para el lugar.",
    doors: [
      { who: "¿Tienes un lugar?", line: "Tu perfil ya está en Mesita. Reclámalo gratis." },
      { who: "¿Vas a salir?", line: "Encuentra un lugar, reserva una mesa, paga por adelantado y regala crédito a tus amigos." },
    ],
  },
  footer: {
    tagline: "© Canzeco Inc · Llegando a Monterrey",
    label: "Pie de página",
    plans: "Planes y precios",
    terms: "Términos",
    privacy: "Privacidad",
  },
  solutions: { guests: GUEST_SOLUTIONS_ES, places: PLACE_SOLUTIONS_ES, modules: MODULES_ES },
};

export const LANDING_WORDS: Record<LandingLang, LandingWords> = { en: EN, es: ES };
