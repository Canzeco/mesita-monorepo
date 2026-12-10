"use client";

import { usePlaceProfileLocale, type PlaceProfileLocale } from "@mesita/place-profile";

// THE PLACE SCREENS' OWN WORDS on the web (MESITA-6437), in the three
// languages the place screen speaks. The language is the one the shell hands
// PlaceProfileI18nProvider, so the host's words and the package's never
// disagree. The sentences are the old guest web's (its place.* keys).

const EN = {
  opensInApp: "Opens in the Mesita app",
  upgrade: "Upgrade this place",
  upgradeSub: "Promote it with Mesita Pro or Max in the app",
  claim: "Claim this business",
  claimSub: "Is this place yours? Manage it on Mesita",
  cancel: "Cancel",
  moreOptions: "more options",
  back: "Back",
  contact: "Contact",
  contactWhatsappSub: "Chat on WhatsApp",
  contactInstagramSub: "Send a direct message",
  contactWebsiteSub: "Visit website",
  contactNone: "No contact details yet.",
  menu: "Menu",
  menuUnavailable: "This menu isn't available.",
  menuPricesDiffer: "Prices may differ at the place.",
  menuPreviewFailed: "Couldn't preview this {kind}",
  menuOpenInTab: "Open it in a new tab to view the full menu.",
  menuOpen: "Open menu",
  menuOpenFull: "Open full",
  mapsTitle: "Open Google Maps?",
  mapsLeaveTo: "You'll leave Mesita to get directions to {place}.",
  mapsLeave: "You'll leave Mesita to get directions.",
  mapsOpen: "Open Google Maps",
  notNow: "Not now",
  linkCopied: "Link copied",
  shareFailed: "Couldn't share this place",
  gone: "That place isn't on Mesita anymore",
  errorTitle: "This place couldn't be loaded",
  errorLine: "Check your connection and try again.",
  tryAgain: "Try again",
} as const;

export type PlaceCopyKey = keyof typeof EN;

const CATALOGS: Record<PlaceProfileLocale, Record<PlaceCopyKey, string>> = {
  en: EN,
  "es-MX": {
    opensInApp: "Se abre en la app de Mesita",
    upgrade: "Upgrade de este lugar",
    upgradeSub: "Promuévelo con Mesita Pro o Max en la app",
    claim: "Reclama este negocio",
    claimSub: "¿Este lugar es tuyo? Adminístralo en Mesita",
    cancel: "Cancelar",
    moreOptions: "más opciones",
    back: "Atrás",
    contact: "Contacto",
    contactWhatsappSub: "Escribe por WhatsApp",
    contactInstagramSub: "Envía un mensaje directo",
    contactWebsiteSub: "Visita el sitio web",
    contactNone: "Aún no hay datos de contacto.",
    menu: "Menú",
    menuUnavailable: "Este menú no está disponible.",
    menuPricesDiffer: "Los precios pueden variar en el lugar.",
    menuPreviewFailed: "No pudimos mostrar la vista previa de este {kind}",
    menuOpenInTab: "Ábrelo en una pestaña nueva para ver el menú completo.",
    menuOpen: "Abrir menú",
    menuOpenFull: "Abrir completo",
    mapsTitle: "¿Abrir Google Maps?",
    mapsLeaveTo: "Saldrás de Mesita para ver cómo llegar a {place}.",
    mapsLeave: "Saldrás de Mesita para ver cómo llegar.",
    mapsOpen: "Abrir Google Maps",
    notNow: "Ahora no",
    linkCopied: "Enlace copiado",
    shareFailed: "No pudimos compartir este lugar",
    gone: "Ese lugar ya no está en Mesita",
    errorTitle: "No pudimos cargar este lugar",
    errorLine: "Revisa tu conexión e inténtalo de nuevo.",
    tryAgain: "Reintentar",
  },
  "pt-BR": {
    opensInApp: "Abre no app Mesita",
    upgrade: "Upgrade deste lugar",
    upgradeSub: "Promova com Mesita Pro ou Max no app",
    claim: "Reivindique este negócio",
    claimSub: "Este lugar é seu? Gerencie no Mesita",
    cancel: "Cancelar",
    moreOptions: "mais opções",
    back: "Voltar",
    contact: "Contato",
    contactWhatsappSub: "Converse pelo WhatsApp",
    contactInstagramSub: "Envie uma mensagem direta",
    contactWebsiteSub: "Visite o site",
    contactNone: "Ainda não há dados de contato.",
    menu: "Cardápio",
    menuUnavailable: "Este cardápio não está disponível.",
    menuPricesDiffer: "Os preços podem ser diferentes no lugar.",
    menuPreviewFailed: "Não foi possível pré-visualizar este {kind}",
    menuOpenInTab: "Abra em uma nova aba para ver o cardápio completo.",
    menuOpen: "Abrir cardápio",
    menuOpenFull: "Abrir completo",
    mapsTitle: "Abrir o Google Maps?",
    mapsLeaveTo: "Você vai sair do Mesita para ver como chegar a {place}.",
    mapsLeave: "Você vai sair do Mesita para ver como chegar.",
    mapsOpen: "Abrir o Google Maps",
    notNow: "Agora não",
    linkCopied: "Link copiado",
    shareFailed: "Não foi possível compartilhar este lugar",
    gone: "Esse lugar não está mais no Mesita",
    errorTitle: "Não foi possível carregar este lugar",
    errorLine: "Verifique sua conexão e tente de novo.",
    tryAgain: "Tentar de novo",
  },
};

export type PlaceCopy = (key: PlaceCopyKey, values?: Readonly<Record<string, string>>) => string;

/** The place screens' words in the shell's language. */
export function usePlaceCopy(): PlaceCopy {
  const locale = usePlaceProfileLocale();
  return (key, values) => {
    const words = CATALOGS[locale]?.[key] ?? EN[key];
    return values ? words.replace(/\{(\w+)\}/g, (slot, name: string) => values[name] ?? slot) : words;
  };
}
