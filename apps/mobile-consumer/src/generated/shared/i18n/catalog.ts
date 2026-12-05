// THE CATALOG (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). place-profile has no i18n
// library of its own (Rules §2: it stays a plain React package, so Next's
// web-consumer and web-business, the two hosts that import it, never gain a
// dependency they didn't ask for) — just this flat key/value map per locale,
// read by the hook in ./index.tsx. Add a key here, in every locale, when a
// screen needs one; nothing here switches the active locale by itself.

// THREE LOCALES (MESITA-5734): English, Spanish and Brazilian Portuguese,
// the host passing the guest's one through PlaceProfileI18nProvider.
export type PlaceProfileLocale = "en" | "es-MX" | "pt-BR";

// THE PAY BUTTON (MESITA-5650): the one button on Buy Credits that takes
// money reads here in each of its states. `payGet` is a sentence with two
// amounts, written `{pay}` and `{get}`; the hook fills them. "Prepay", the
// first key (MESITA-5148), lost its caller with MESITA-5584 and went.
// TODAY'S LIMIT (MESITA-5760): the line a buy refused with `daily_limit`
// leaves under the basket. It names no number: the number is Pato's to edit.
// MESITA-5896: it says when buying opens again, from the refusal's
// `retry_at` (lib/limit-reopen.ts picks the key): at a time today
// (`{time}`), tomorrow at a time, or on a date (`{date}`); `dailyLimit`
// alone when the answer named no time.
// WELCOME'S MISSING REQUIREMENTS (MESITA-5785): the grey Welcome row names
// what the server lists as missing, "Verify your phone and add a photo to
// unlock". One phrase per requirement, the word that joins the last two,
// and the sentence around them (`{items}`); lib/offers.ts welcomeMissingWords
// composes it, web and phone alike (this file travels to the phone with it).
export type PlaceProfileCatalogKey =
  | "selectOffer"
  | "payGet"
  | "pay"
  | "paying"
  | "addCard"
  | "dailyLimit"
  | "dailyLimitToday"
  | "dailyLimitTomorrow"
  | "dailyLimitOn"
  | "welcomeNeedsPhone"
  | "welcomeNeedsInstagram"
  | "welcomeNeedsPhoto"
  | "listAnd"
  | "welcomeUnlock";

export const PLACE_PROFILE_CATALOGS: Readonly<Record<PlaceProfileLocale, Readonly<Record<PlaceProfileCatalogKey, string>>>> = {
  en: {
    selectOffer: "Select an offer",
    payGet: "Pay {pay} · Get {get}",
    pay: "Pay",
    paying: "Paying…",
    addCard: "Add a card",
    dailyLimit: "You've reached the purchase limit for now. Try again later.",
    dailyLimitToday: "You've reached the purchase limit for now. You can buy again at {time}.",
    dailyLimitTomorrow: "You've reached the purchase limit for now. You can buy again tomorrow at {time}.",
    dailyLimitOn: "You've reached the purchase limit for now. You can buy again on {date}.",
    welcomeNeedsPhone: "verify your phone",
    welcomeNeedsInstagram: "add your Instagram",
    welcomeNeedsPhoto: "add a photo",
    listAnd: "and",
    welcomeUnlock: "{items} to unlock",
  },
  "es-MX": {
    selectOffer: "Elige una oferta",
    payGet: "Pay {pay} · Recibe {get}",
    pay: "Pay",
    paying: "Pagando…",
    addCard: "Agrega una tarjeta",
    dailyLimit: "Llegaste al límite de compras por ahora. Inténtalo más tarde.",
    dailyLimitToday: "Llegaste al límite de compras por ahora. Puedes volver a comprar hoy desde las {time}.",
    dailyLimitTomorrow: "Llegaste al límite de compras por ahora. Puedes volver a comprar mañana desde las {time}.",
    dailyLimitOn: "Llegaste al límite de compras por ahora. Puedes volver a comprar el {date}.",
    welcomeNeedsPhone: "verifica tu teléfono",
    welcomeNeedsInstagram: "agrega tu Instagram",
    welcomeNeedsPhoto: "agrega una foto",
    listAnd: "y",
    welcomeUnlock: "{items} para desbloquear",
  },
  "pt-BR": {
    selectOffer: "Escolha uma oferta",
    payGet: "Pay {pay} · Receba {get}",
    pay: "Pay",
    paying: "Pagando…",
    addCard: "Adicione um cartão",
    dailyLimit: "Você atingiu o limite de compras por agora. Tente de novo mais tarde.",
    dailyLimitToday: "Você atingiu o limite de compras por agora. Pode comprar de novo hoje a partir das {time}.",
    dailyLimitTomorrow: "Você atingiu o limite de compras por agora. Pode comprar de novo amanhã a partir das {time}.",
    dailyLimitOn: "Você atingiu o limite de compras por agora. Pode comprar de novo em {date}.",
    welcomeNeedsPhone: "verifique seu telefone",
    welcomeNeedsInstagram: "adicione seu Instagram",
    welcomeNeedsPhoto: "adicione uma foto",
    listAnd: "e",
    welcomeUnlock: "{items} para desbloquear",
  },
};
