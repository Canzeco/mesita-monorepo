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
  | "welcomeUnlock"
  // THE PLACE SCREEN (MESITA-5822): its explanations, hints, empty states
  // and errors. Buttons, tiles, tab names, box titles and product names stay
  // English words in the components (Pato, 2026-12-04: only explanations and
  // longer text are translated); the place's own data (name, menu, reviews,
  // description) is never translated. A key missing in one locale fails
  // `place-profile · typecheck`, the Record below being total.
  | "noOverviewTitle"
  | "noOverviewLine"
  | "noActivityTitle"
  | "noActivityLine"
  | "noReviewsTitle"
  | "noReviewsLine"
  | "reviewsNamesHidden"
  | "offReserve"
  | "offOffers"
  | "prepayPaused"
  | "createFailedTitle"
  | "soonLead"
  | "soonWhere"
  | "soonMenu"
  | "soonComing"
  | "noMenuTitle"
  | "noMenuLine"
  | "menuReference"
  | "creditsHowTitle"
  | "creditsHowLead"
  | "prepayHowTitle"
  | "prepayHowLead"
  | "prepayStepPay"
  | "prepayStepGet"
  | "prepayStepWait"
  | "prepayStepBonus"
  | "prepayHowNote"
  | "welcomeFirst"
  | "welcomeFirstBonus"
  | "priceChanged"
  | "bankDeclined"
  | "soldOutAll"
  | "noPrepayOffers"
  | "cardsLoadFailed"
  | "confirmTitle"
  | "confirmPayNow"
  | "confirmCreditNow"
  | "placeFullTitle"
  | "placeFullLine"
  | "receiptConfirmingTitle"
  | "receiptConfirmingLine"
  | "receiptYouPaid"
  | "receiptCard"
  | "receiptDate"
  | "receiptReadyNow"
  | "receiptYouGet"
  | "receiptBonusAt"
  | "receiptBonusLater";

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
    noOverviewTitle: "No overview yet",
    noOverviewLine: "The overview of this place will show up here.",
    noActivityTitle: "No activity here",
    noActivityLine: "Who viewed and saved this place shows here.",
    noReviewsTitle: "No reviews yet",
    noReviewsLine: "Reviews of this place will show up here.",
    reviewsNamesHidden: "Names hidden for privacy",
    offReserve: "This place doesn't offer reservations.",
    offOffers: "This place has no offers right now.",
    prepayPaused: "Prepay is paused for a moment. Try again soon.",
    createFailedTitle: "Couldn't create this profile",
    soonLead: "Order and pay from your phone.",
    soonWhere: "At your table or for takeaway.",
    soonMenu: "See photos and videos of every dish, and ask AI about ingredients, calories and more.",
    soonComing: "Coming soon",
    noMenuTitle: "No menu available yet",
    noMenuLine: "This place hasn't uploaded a menu yet.",
    menuReference: "Reference only — current product prices may differ at the place.",
    creditsHowTitle: "How credits work",
    creditsHowLead: "Prepay at this place and get a bonus to spend on your visits here.",
    prepayHowTitle: "How Prepay works",
    prepayHowLead: "Prepay now and get a bonus to spend here on your next visits.",
    prepayStepPay: "Tap it, then pay with your card.",
    prepayStepGet: "What you paid is in your Wallet right away, as credits to spend here.",
    prepayStepWait: "Nothing to do. Your bonus lands by itself.",
    prepayStepBonus: "Your bonus is added: {get} in credits from the {pay} you paid.",
    prepayHowNote:
      "Welcome is only one per place, your first time here. Small, Medium and Big you can buy again, while the place has credit left to sell. To spend your credit, open Pay and show your QR to your waiter: it pays any bill at this place, never the tip, and never expires. You can also send it to a friend as a gift.",
    welcomeFirst: "Your first one here is Welcome.",
    welcomeFirstBonus: "Your first one here is {bonus}.",
    priceChanged: "Prices here changed. Check the new amounts.",
    bankDeclined: "Your bank didn't approve the payment.",
    soldOutAll: "This place has sold all its credit for now.",
    noPrepayOffers: "No Prepay offers yet.",
    cardsLoadFailed: "Couldn't load your cards",
    confirmTitle: "Confirm your purchase",
    confirmPayNow: "You pay now",
    confirmCreditNow: "Credit, ready now",
    placeFullTitle: "Full for now",
    placeFullLine: "{name} can't give out this much credit right now. You weren't charged. Try fewer bonuses, or come back later.",
    receiptConfirmingTitle: "Confirming your payment",
    receiptConfirmingLine: "Your bank is confirming it. Your credits show once it does.",
    receiptYouPaid: "You paid",
    receiptCard: "Card",
    receiptDate: "Date",
    receiptReadyNow: "Ready now",
    receiptYouGet: "You get",
    receiptBonusAt: "Bonus lands at {time}",
    receiptBonusLater: "Bonus in 3 hours",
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
    noOverviewTitle: "Aún no hay resumen",
    noOverviewLine: "El resumen de este lugar aparecerá aquí.",
    noActivityTitle: "Aún no hay actividad",
    noActivityLine: "Aquí aparece quién vio y guardó este lugar.",
    noReviewsTitle: "Aún no hay reseñas",
    noReviewsLine: "Las reseñas de este lugar aparecerán aquí.",
    reviewsNamesHidden: "Nombres ocultos por privacidad",
    offReserve: "Este lugar no acepta reservaciones.",
    offOffers: "Este lugar no tiene ofertas por ahora.",
    prepayPaused: "Prepay está en pausa por un momento. Inténtalo de nuevo pronto.",
    createFailedTitle: "No se pudo crear este perfil",
    soonLead: "Ordena y paga desde tu teléfono.",
    soonWhere: "En tu mesa o para llevar.",
    soonMenu: "Mira fotos y videos de cada platillo, y pregúntale a la IA por ingredientes, calorías y más.",
    soonComing: "Muy pronto",
    noMenuTitle: "Aún no hay menú",
    noMenuLine: "Este lugar todavía no ha subido su menú.",
    menuReference: "Solo de referencia — los precios actuales pueden variar en el lugar.",
    creditsHowTitle: "Cómo funcionan los créditos",
    creditsHowLead: "Haz Prepay en este lugar y recibe un bono para gastar en tus visitas aquí.",
    prepayHowTitle: "Cómo funciona Prepay",
    prepayHowLead: "Haz Prepay ahora y recibe un bono para gastar aquí en tus próximas visitas.",
    prepayStepPay: "Tócala y paga con tu tarjeta.",
    prepayStepGet: "Lo que pagaste queda en tu Wallet al instante, como créditos para gastar aquí.",
    prepayStepWait: "No tienes que hacer nada. Tu bono llega solo.",
    prepayStepBonus: "Se suma tu bono: {get} en créditos por los {pay} que pagaste.",
    prepayHowNote:
      "Welcome es solo uno por lugar, tu primera vez aquí. Small, Medium y Big los puedes volver a comprar mientras el lugar tenga crédito para vender. Para usar tu crédito, abre Pay y muestra tu QR a tu mesero: paga cualquier cuenta en este lugar, nunca la propina, y nunca vence. También puedes enviarlo a un amigo como regalo.",
    welcomeFirst: "Tu primera compra aquí es Welcome.",
    welcomeFirstBonus: "Tu primera compra aquí es {bonus}.",
    priceChanged: "Los precios aquí cambiaron. Revisa los nuevos montos.",
    bankDeclined: "Tu banco no aprobó el pago.",
    soldOutAll: "Este lugar vendió todo su crédito por ahora.",
    noPrepayOffers: "Aún no hay ofertas de Prepay.",
    cardsLoadFailed: "No se pudieron cargar tus tarjetas",
    confirmTitle: "Confirma tu compra",
    confirmPayNow: "Pagas ahora",
    confirmCreditNow: "Crédito, listo ya",
    placeFullTitle: "Lleno por ahora",
    placeFullLine: "{name} no puede dar tanto crédito en este momento. No se te cobró. Prueba con menos bonos o vuelve más tarde.",
    receiptConfirmingTitle: "Confirmando tu pago",
    receiptConfirmingLine: "Tu banco lo está confirmando. Tus créditos aparecen en cuanto lo haga.",
    receiptYouPaid: "Pagaste",
    receiptCard: "Tarjeta",
    receiptDate: "Fecha",
    receiptReadyNow: "Listo ya",
    receiptYouGet: "Recibes",
    receiptBonusAt: "El bono llega a las {time}",
    receiptBonusLater: "Bono en 3 horas",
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
    noOverviewTitle: "Ainda não há resumo",
    noOverviewLine: "O resumo deste lugar vai aparecer aqui.",
    noActivityTitle: "Ainda não há atividade",
    noActivityLine: "Aqui aparece quem viu e salvou este lugar.",
    noReviewsTitle: "Ainda não há avaliações",
    noReviewsLine: "As avaliações deste lugar vão aparecer aqui.",
    reviewsNamesHidden: "Nomes ocultos por privacidade",
    offReserve: "Este lugar não aceita reservas.",
    offOffers: "Este lugar não tem ofertas no momento.",
    prepayPaused: "Prepay está pausado por um momento. Tente de novo em breve.",
    createFailedTitle: "Não foi possível criar este perfil",
    soonLead: "Peça e pague pelo celular.",
    soonWhere: "Na sua mesa ou para viagem.",
    soonMenu: "Veja fotos e vídeos de cada prato, e pergunte à IA sobre ingredientes, calorias e mais.",
    soonComing: "Em breve",
    noMenuTitle: "Ainda não há cardápio",
    noMenuLine: "Este lugar ainda não enviou um cardápio.",
    menuReference: "Apenas referência — os preços atuais podem ser diferentes no lugar.",
    creditsHowTitle: "Como funcionam os créditos",
    creditsHowLead: "Faça Prepay neste lugar e ganhe um bônus para gastar nas suas visitas aqui.",
    prepayHowTitle: "Como funciona o Prepay",
    prepayHowLead: "Faça Prepay agora e ganhe um bônus para gastar aqui nas próximas visitas.",
    prepayStepPay: "Toque nela e pague com seu cartão.",
    prepayStepGet: "O que você pagou já fica na sua Wallet, como créditos para gastar aqui.",
    prepayStepWait: "Você não precisa fazer nada. Seu bônus chega sozinho.",
    prepayStepBonus: "Seu bônus é somado: {get} em créditos pelos {pay} que você pagou.",
    prepayHowNote:
      "Welcome é só um por lugar, na sua primeira vez aqui. Small, Medium e Big você pode comprar de novo, enquanto o lugar tiver crédito para vender. Para usar seu crédito, abra Pay e mostre seu QR ao garçom: ele paga qualquer conta neste lugar, nunca a gorjeta, e nunca expira. Você também pode enviá-lo a um amigo como presente.",
    welcomeFirst: "Sua primeira compra aqui é Welcome.",
    welcomeFirstBonus: "Sua primeira compra aqui é {bonus}.",
    priceChanged: "Os preços aqui mudaram. Confira os novos valores.",
    bankDeclined: "Seu banco não aprovou o pagamento.",
    soldOutAll: "Este lugar vendeu todo o seu crédito por enquanto.",
    noPrepayOffers: "Ainda não há ofertas de Prepay.",
    cardsLoadFailed: "Não foi possível carregar seus cartões",
    confirmTitle: "Confirme sua compra",
    confirmPayNow: "Você paga agora",
    confirmCreditNow: "Crédito, pronto agora",
    placeFullTitle: "Lotado por enquanto",
    placeFullLine: "{name} não pode dar tanto crédito agora. Você não foi cobrado. Tente menos bônus ou volte mais tarde.",
    receiptConfirmingTitle: "Confirmando seu pagamento",
    receiptConfirmingLine: "Seu banco está confirmando. Seus créditos aparecem assim que ele confirmar.",
    receiptYouPaid: "Você pagou",
    receiptCard: "Cartão",
    receiptDate: "Data",
    receiptReadyNow: "Pronto agora",
    receiptYouGet: "Você recebe",
    receiptBonusAt: "O bônus chega às {time}",
    receiptBonusLater: "Bônus em 3 horas",
  },
};
