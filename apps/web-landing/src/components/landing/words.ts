// The words the landing kit's nav and footer print, on /pricing, /terms and
// /privacy, in English and Spanish (es-MX).

export type LandingLang = "en" | "es";

const EN = {
  nav: {
    guests: "Guests",
    restaurants: "Restaurants",
    modules: "Modules",
    offers: "Offers",
    pricing: "Pricing",
  },
  footer: {
    tagline: "© Canzeco Inc · Launching in Monterrey",
    label: "Footer",
    plans: "Plans and prices",
    terms: "Terms",
    privacy: "Privacy",
  },
};

type LandingWords = typeof EN;

const ES: LandingWords = {
  nav: {
    guests: "Comensales",
    restaurants: "Restaurantes",
    modules: "Módulos",
    offers: "Offers",
    pricing: "Precios",
  },
  footer: {
    tagline: "© Canzeco Inc · Llegando a Monterrey",
    label: "Pie de página",
    plans: "Planes y precios",
    terms: "Términos",
    privacy: "Privacidad",
  },
};

export const LANDING_WORDS: Record<LandingLang, LandingWords> = { en: EN, es: ES };
