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
// PREPAY'S WAIT SCENE (MESITA-5951): its title (`prepaySceneWait`, the wait
// in braces) and the bare wait the clock shows (`waitSpan*`, "3 hours" with
// no "in"; lib/offers.ts bonusWaitSpan). The other scenes' Pay and Get and
// the Credits label are glossary words and stay English.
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
  | "prepaySceneWait"
  | "waitSpanHour"
  | "waitSpanHours"
  | "waitSpanMinute"
  | "waitSpanMinutes"
  | "prepayHowNote"
  | "welcomeFirst"
  | "welcomeFirstBonus"
  | "priceChanged"
  | "postStory"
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
  | "receiptBonusLater"
  // THE SHARED WORD MODULES (MESITA-5923): the sentences lib/credits-help.ts
  // and lib/offers.ts write, read here by locale (placeProfileWord) so one
  // catalog serves the place screen, Settings › FAQs, the tickets and the
  // phone. Lock words, buttons and product names (Pay, Get, Prepay, Welcome,
  // Small, Medium, Big, Sold out, Processing) stay English.
  | "inPersonTitle"
  | "inPersonText"
  | "creditsFooter"
  | "ruleBuyTitle"
  | "ruleBuyText"
  | "ruleBonusTitle"
  | "ruleBonusText"
  | "ruleTableTitle"
  | "ruleTableText"
  | "ruleExpireTitle"
  | "ruleExpireText"
  | "ruleGiftTitle"
  | "ruleGiftText"
  | "answerNo"
  | "faqWhatQ"
  | "faqWhatA"
  | "faqDeliveryQ"
  | "faqNoAppQ"
  | "faqNoAppA"
  | "faqBonusQ"
  | "faqBonusA"
  | "faqExpireQ"
  | "faqExpireA"
  | "faqTipQ"
  | "faqTipA"
  | "faqHowQ"
  | "faqHowA"
  | "faqGiftQ"
  | "faqGiftA"
  | "faqRefundQ"
  | "faqRefundA"
  | "faqVerifiedQ"
  | "faqVerifiedA"
  | "faqAddQ"
  | "faqAddA"
  | "lockUsed"
  | "lockOff"
  | "lockPaused"
  | "lockNotHere"
  | "welcomeOnlyOne"
  | "waitNow"
  | "waitHour"
  | "waitHours"
  | "waitMinute"
  | "waitMinutes"
  | "waitRowHours"
  | "waitRowMinutes"
  | "splitNow"
  | "splitUseNow"
  | "splitBonus"
  | "placeCredit"
  | "bonusLandsAt"
  | "bonusLanded"
  | "bonusMorePending"
  | "receiptReady"
  | "confirmBonusLands"
  | "confirmBonusNow"
  | "confirmBonusAt"
  | "partAvailableNow"
  | "partAvailableAt"
  | "partAvailableSoon"
  | "partAvailable"
  | "signGateSaveTitle"
  | "signGateSaveLine"
  | "signGateReserveTitle"
  | "signGateReserveLine"
  | "signGateOffersTitle"
  | "signGateOffersLine"
  | "signGatePayTitle"
  | "signGatePayLine"
  | "signGateSocialTitle"
  | "signGateSocialLine"
  | "signGateGiftTitle"
  | "signGateGiftLine"
  | "signGatePlainTitle"
  | "signGatePlainLine";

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
    prepaySceneWait: "Wait {wait}",
    waitSpanHour: "1 hour",
    waitSpanHours: "{n} hours",
    waitSpanMinute: "1 minute",
    waitSpanMinutes: "{n} minutes",
    prepayHowNote:
      "Welcome is only one per place, your first time here. Small, Medium and Big you can buy again, while the place has credit left to sell. To spend your credit, open Pay and show your QR to your waiter: it pays any bill at this place, never the tip, and never expires. You can also send it to a friend as a gift.",
    welcomeFirst: "Your first one here is Welcome.",
    welcomeFirstBonus: "Your first one here is {bonus}.",
    priceChanged: "Prices here changed. Check the new amounts.",
    postStory: "Post a Story tagging the place · Show your waiter",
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
    inPersonTitle: "In person, with the Mesita app",
    inPersonText:
      "Credits are for visits inside the restaurant, and you pay with them only in the Mesita app: open Pay Bill and show your QR to your waiter. They don't work in Uber Eats, DoorDash, Rappi or any other delivery app.",
    creditsFooter: "Credits work only here, in person, with the Mesita app, and never expire.",
    ruleBuyTitle: "Buy credits",
    ruleBuyText: "Pick an offer and pay with your card. What you pay is yours to use right away.",
    ruleBonusTitle: "Get your bonus",
    ruleBonusText: "Your bonus lands 3 hours later, by itself.",
    ruleTableTitle: "Pay at the table",
    ruleTableText: "Open Pay Bill and show your QR to your waiter. Credits pay any bill at this place, never the tip.",
    ruleExpireTitle: "Never expire",
    ruleExpireText: "Credits stay on your card until you use them.",
    ruleGiftTitle: "Send a gift",
    ruleGiftText: "Tap Send Gift to share a link. The first friend who accepts it gets the credit.",
    answerNo: "No.",
    faqWhatQ: "What are credits?",
    faqWhatA: "Money you prepay at one place, plus a bonus. You spend them on your bills at that place only.",
    faqDeliveryQ: "Can I use credits for delivery?",
    faqNoAppQ: "Can I pay with credits without the app?",
    faqNoAppA: "No. Credits work only in the Mesita app. Open Pay Bill and show your QR to your waiter.",
    faqBonusQ: "When does my bonus arrive?",
    faqBonusA: "3 hours after you buy. What you paid is ready right away.",
    faqExpireQ: "Do credits expire?",
    faqExpireA: "No, never.",
    faqTipQ: "Can credits pay the tip?",
    faqTipA: "No. Credits pay the bill only. Pay the tip by card or cash.",
    faqHowQ: "How do I pay with credits?",
    faqHowA: "At the place, open Pay Bill and show your QR to your waiter.",
    faqGiftQ: "Can I send credits to a friend?",
    faqGiftA: "Yes. On the place's card, tap Send Gift and share the link. The first person who accepts it gets the credit. Until then, you can take it back.",
    faqRefundQ: "Can I get a refund?",
    faqRefundA: "Ask the place, or write to us from Contact. A refunded purchase takes back its credits and bonus. Refunds show in Settings › Refunds.",
    faqVerifiedQ: "What does Verified mean on Instagram?",
    faqVerifiedA:
      "Verified means you proved the handle is yours by sending us a one-time code from that account. Not verified means it's saved but not checked.",
    faqAddQ: "How do I add a place?",
    faqAddA: "Tap Add a place on Home or Search and find it. An AI builds its profile from the web. If adding costs something, you see the price before you pay.",
    lockUsed: "You had yours here",
    lockOff: "Not available",
    lockPaused: "Paused for now",
    lockNotHere: "Not at this place yet",
    welcomeOnlyOne: "Only one per guest",
    waitNow: "now",
    waitHour: "in 1 hour",
    waitHours: "in {n} hours",
    waitMinute: "in 1 minute",
    waitMinutes: "in {n} minutes",
    waitRowHours: "in {n} h",
    waitRowMinutes: "in {n} min",
    splitNow: "{amount} now",
    splitUseNow: "{amount} to use now",
    splitBonus: "+{amount} bonus {wait}",
    placeCredit: "{available} of {limit} credits available",
    bonusLandsAt: "{amount} lands at {time}",
    bonusLanded: "{amount} landed",
    bonusMorePending: "more pending",
    receiptReady: "{amount} ready now.",
    confirmBonusLands: "Bonus, lands {wait}",
    confirmBonusNow: "Bonus, now",
    confirmBonusAt: "at {time}",
    partAvailableNow: "Available now",
    partAvailableAt: "Available at {time}",
    partAvailableSoon: "Available soon",
    partAvailable: "Available",
    signGateSaveTitle: "Sign in to save places",
    signGateSaveLine: "Keep the places you love in one list, on any phone.",
    signGateReserveTitle: "Sign in to book",
    signGateReserveLine: "Reserve a table in a few taps.",
    signGateOffersTitle: "Sign in to get this offer",
    signGateOffersLine: "Buy credit at this place and get the bonus on top.",
    signGatePayTitle: "Sign in to pay",
    signGatePayLine: "Pay the bill from your phone at the table.",
    signGateSocialTitle: "Sign in to see people",
    signGateSocialLine: "See who goes where and what they like.",
    signGateGiftTitle: "Sign in to take your credit",
    signGateGiftLine: "A friend sent you credit. Sign in to keep it.",
    signGatePlainTitle: "Sign in to continue",
    signGatePlainLine: "Save places, book tables and get offers.",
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
    prepaySceneWait: "Espera {wait}",
    waitSpanHour: "1 hora",
    waitSpanHours: "{n} horas",
    waitSpanMinute: "1 minuto",
    waitSpanMinutes: "{n} minutos",
    prepayHowNote:
      "Welcome es solo uno por lugar, tu primera vez aquí. Small, Medium y Big los puedes volver a comprar mientras el lugar tenga crédito para vender. Para usar tu crédito, abre Pay y muestra tu QR a tu mesero: paga cualquier cuenta en este lugar, nunca la propina, y nunca vence. También puedes enviarlo a un amigo como regalo.",
    welcomeFirst: "Tu primera compra aquí es Welcome.",
    welcomeFirstBonus: "Tu primera compra aquí es {bonus}.",
    priceChanged: "Los precios aquí cambiaron. Revisa los nuevos montos.",
    postStory: "Publica una Historia etiquetando al lugar · Muéstrasela a tu mesero",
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
    inPersonTitle: "En persona, con la app de Mesita",
    inPersonText:
      "Los créditos son para visitas dentro del restaurante, y solo pagas con ellos en la app de Mesita: abre Pay Bill y muestra tu QR a tu mesero. No funcionan en Uber Eats, DoorDash, Rappi ni en ninguna otra app de entregas.",
    creditsFooter: "Los créditos solo funcionan aquí, en persona, con la app de Mesita, y nunca vencen.",
    ruleBuyTitle: "Compra créditos",
    ruleBuyText: "Elige una oferta y paga con tu tarjeta. Lo que pagas es tuyo para usarlo de inmediato.",
    ruleBonusTitle: "Recibe tu bono",
    ruleBonusText: "Tu bono llega 3 horas después, solo.",
    ruleTableTitle: "Paga en la mesa",
    ruleTableText: "Abre Pay Bill y muestra tu QR a tu mesero. Los créditos pagan cualquier cuenta en este lugar, nunca la propina.",
    ruleExpireTitle: "Nunca vencen",
    ruleExpireText: "Los créditos se quedan en tu tarjeta hasta que los uses.",
    ruleGiftTitle: "Envía un regalo",
    ruleGiftText: "Toca Send Gift para compartir un enlace. El primer amigo que lo acepte recibe el crédito.",
    answerNo: "No.",
    faqWhatQ: "¿Qué son los créditos?",
    faqWhatA: "Dinero que prepagas en un lugar, más un bono. Los gastas solo en tus cuentas de ese lugar.",
    faqDeliveryQ: "¿Puedo usar créditos para pedidos a domicilio?",
    faqNoAppQ: "¿Puedo pagar con créditos sin la app?",
    faqNoAppA: "No. Los créditos solo funcionan en la app de Mesita. Abre Pay Bill y muestra tu QR a tu mesero.",
    faqBonusQ: "¿Cuándo llega mi bono?",
    faqBonusA: "3 horas después de tu compra. Lo que pagaste está listo de inmediato.",
    faqExpireQ: "¿Los créditos vencen?",
    faqExpireA: "No, nunca.",
    faqTipQ: "¿Los créditos pueden pagar la propina?",
    faqTipA: "No. Los créditos solo pagan la cuenta. Paga la propina con tarjeta o en efectivo.",
    faqHowQ: "¿Cómo pago con créditos?",
    faqHowA: "En el lugar, abre Pay Bill y muestra tu QR a tu mesero.",
    faqGiftQ: "¿Puedo enviar créditos a un amigo?",
    faqGiftA: "Sí. En la tarjeta del lugar, toca Send Gift y comparte el enlace. La primera persona que lo acepte recibe el crédito. Hasta entonces, puedes recuperarlo.",
    faqRefundQ: "¿Puedo pedir un reembolso?",
    faqRefundA: "Pregúntale al lugar o escríbenos desde Contact. Una compra reembolsada retira sus créditos y su bono. Los reembolsos aparecen en Settings › Refunds.",
    faqVerifiedQ: "¿Qué significa Verified en Instagram?",
    faqVerifiedA:
      "Verified significa que demostraste que la cuenta es tuya enviándonos un código de un solo uso desde ella. Not verified significa que está guardada pero sin comprobar.",
    faqAddQ: "¿Cómo agrego un lugar?",
    faqAddA: "Toca Add a place en Home o Search y búscalo. Una IA arma su perfil con lo que hay en la web. Si agregarlo cuesta algo, ves el precio antes de pagar.",
    lockUsed: "Ya tuviste el tuyo aquí",
    lockOff: "No disponible",
    lockPaused: "En pausa por ahora",
    lockNotHere: "Aún no en este lugar",
    welcomeOnlyOne: "Solo uno por persona",
    waitNow: "ahora",
    waitHour: "en 1 hora",
    waitHours: "en {n} horas",
    waitMinute: "en 1 minuto",
    waitMinutes: "en {n} minutos",
    waitRowHours: "en {n} h",
    waitRowMinutes: "en {n} min",
    splitNow: "{amount} ahora",
    splitUseNow: "{amount} para usar ya",
    splitBonus: "+{amount} de bono {wait}",
    placeCredit: "{available} de {limit} en créditos disponibles",
    bonusLandsAt: "{amount} llega a las {time}",
    bonusLanded: "{amount} ya llegó",
    bonusMorePending: "más pendientes",
    receiptReady: "{amount} listo ya.",
    confirmBonusLands: "Bono, llega {wait}",
    confirmBonusNow: "Bono, ahora",
    confirmBonusAt: "a las {time}",
    partAvailableNow: "Disponible ya",
    partAvailableAt: "Disponible a las {time}",
    partAvailableSoon: "Disponible pronto",
    partAvailable: "Disponible",
    signGateSaveTitle: "Inicia sesión para guardar lugares",
    signGateSaveLine: "Guarda los lugares que te encantan en una lista, en cualquier teléfono.",
    signGateReserveTitle: "Inicia sesión para reservar",
    signGateReserveLine: "Reserva una mesa en unos toques.",
    signGateOffersTitle: "Inicia sesión para obtener esta oferta",
    signGateOffersLine: "Compra crédito en este lugar y obtén el bono encima.",
    signGatePayTitle: "Inicia sesión para pagar",
    signGatePayLine: "Paga la cuenta desde tu teléfono en la mesa.",
    signGateSocialTitle: "Inicia sesión para ver a la gente",
    signGateSocialLine: "Mira quién va a dónde y qué le gusta.",
    signGateGiftTitle: "Inicia sesión para tomar tu crédito",
    signGateGiftLine: "Un amigo te envió crédito. Inicia sesión para quedártelo.",
    signGatePlainTitle: "Inicia sesión para continuar",
    signGatePlainLine: "Guarda lugares, reserva mesas y obtén ofertas.",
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
    prepaySceneWait: "Aguarde {wait}",
    waitSpanHour: "1 hora",
    waitSpanHours: "{n} horas",
    waitSpanMinute: "1 minuto",
    waitSpanMinutes: "{n} minutos",
    prepayHowNote:
      "Welcome é só um por lugar, na sua primeira vez aqui. Small, Medium e Big você pode comprar de novo, enquanto o lugar tiver crédito para vender. Para usar seu crédito, abra Pay e mostre seu QR ao garçom: ele paga qualquer conta neste lugar, nunca a gorjeta, e nunca expira. Você também pode enviá-lo a um amigo como presente.",
    welcomeFirst: "Sua primeira compra aqui é Welcome.",
    welcomeFirstBonus: "Sua primeira compra aqui é {bonus}.",
    priceChanged: "Os preços aqui mudaram. Confira os novos valores.",
    postStory: "Publique um Story marcando o lugar · Mostre ao seu garçom",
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
    inPersonTitle: "Pessoalmente, com o app Mesita",
    inPersonText:
      "Os créditos são para visitas dentro do restaurante, e você paga com eles só no app Mesita: abra Pay Bill e mostre seu QR ao garçom. Eles não funcionam no Uber Eats, DoorDash, Rappi nem em nenhum outro app de delivery.",
    creditsFooter: "Os créditos só funcionam aqui, pessoalmente, com o app Mesita, e nunca expiram.",
    ruleBuyTitle: "Compre créditos",
    ruleBuyText: "Escolha uma oferta e pague com seu cartão. O que você paga já é seu para usar na hora.",
    ruleBonusTitle: "Receba seu bônus",
    ruleBonusText: "Seu bônus chega 3 horas depois, sozinho.",
    ruleTableTitle: "Pague na mesa",
    ruleTableText: "Abra Pay Bill e mostre seu QR ao garçom. Os créditos pagam qualquer conta neste lugar, nunca a gorjeta.",
    ruleExpireTitle: "Nunca expiram",
    ruleExpireText: "Os créditos ficam no seu cartão até você usá-los.",
    ruleGiftTitle: "Envie um presente",
    ruleGiftText: "Toque em Send Gift para compartilhar um link. O primeiro amigo que aceitar recebe o crédito.",
    answerNo: "Não.",
    faqWhatQ: "O que são créditos?",
    faqWhatA: "Dinheiro que você paga antes em um lugar, mais um bônus. Você os usa só nas suas contas desse lugar.",
    faqDeliveryQ: "Posso usar créditos para delivery?",
    faqNoAppQ: "Posso pagar com créditos sem o app?",
    faqNoAppA: "Não. Os créditos só funcionam no app Mesita. Abra Pay Bill e mostre seu QR ao garçom.",
    faqBonusQ: "Quando meu bônus chega?",
    faqBonusA: "3 horas depois da compra. O que você pagou fica pronto na hora.",
    faqExpireQ: "Os créditos expiram?",
    faqExpireA: "Não, nunca.",
    faqTipQ: "Os créditos podem pagar a gorjeta?",
    faqTipA: "Não. Os créditos pagam só a conta. Pague a gorjeta com cartão ou em dinheiro.",
    faqHowQ: "Como pago com créditos?",
    faqHowA: "No lugar, abra Pay Bill e mostre seu QR ao garçom.",
    faqGiftQ: "Posso enviar créditos a um amigo?",
    faqGiftA: "Sim. No cartão do lugar, toque em Send Gift e compartilhe o link. A primeira pessoa que aceitar recebe o crédito. Até lá, você pode pegá-lo de volta.",
    faqRefundQ: "Posso pedir reembolso?",
    faqRefundA: "Pergunte ao lugar ou escreva para nós em Contact. Uma compra reembolsada retira seus créditos e o bônus. Os reembolsos aparecem em Settings › Refunds.",
    faqVerifiedQ: "O que significa Verified no Instagram?",
    faqVerifiedA:
      "Verified significa que você provou que a conta é sua enviando um código de uso único a partir dela. Not verified significa que está salva, mas não conferida.",
    faqAddQ: "Como adiciono um lugar?",
    faqAddA: "Toque em Add a place em Home ou Search e encontre-o. Uma IA monta o perfil com o que há na web. Se adicionar custar algo, você vê o preço antes de pagar.",
    lockUsed: "Você já teve o seu aqui",
    lockOff: "Indisponível",
    lockPaused: "Pausado por enquanto",
    lockNotHere: "Ainda não neste lugar",
    welcomeOnlyOne: "Só um por pessoa",
    waitNow: "agora",
    waitHour: "em 1 hora",
    waitHours: "em {n} horas",
    waitMinute: "em 1 minuto",
    waitMinutes: "em {n} minutos",
    waitRowHours: "em {n} h",
    waitRowMinutes: "em {n} min",
    splitNow: "{amount} agora",
    splitUseNow: "{amount} para usar agora",
    splitBonus: "+{amount} de bônus {wait}",
    placeCredit: "{available} de {limit} em créditos disponíveis",
    bonusLandsAt: "{amount} chega às {time}",
    bonusLanded: "{amount} já chegou",
    bonusMorePending: "mais pendentes",
    receiptReady: "{amount} pronto agora.",
    confirmBonusLands: "Bônus, chega {wait}",
    confirmBonusNow: "Bônus, agora",
    confirmBonusAt: "às {time}",
    partAvailableNow: "Disponível agora",
    partAvailableAt: "Disponível às {time}",
    partAvailableSoon: "Disponível em breve",
    partAvailable: "Disponível",
    signGateSaveTitle: "Entre para salvar lugares",
    signGateSaveLine: "Guarde os lugares que você ama em uma lista, em qualquer celular.",
    signGateReserveTitle: "Entre para reservar",
    signGateReserveLine: "Reserve uma mesa em poucos toques.",
    signGateOffersTitle: "Entre para pegar esta oferta",
    signGateOffersLine: "Compre crédito neste lugar e ganhe o bônus por cima.",
    signGatePayTitle: "Entre para pagar",
    signGatePayLine: "Pague a conta pelo celular na mesa.",
    signGateSocialTitle: "Entre para ver as pessoas",
    signGateSocialLine: "Veja quem vai aonde e do que gosta.",
    signGateGiftTitle: "Entre para pegar seu crédito",
    signGateGiftLine: "Um amigo enviou crédito para você. Entre para ficar com ele.",
    signGatePlainTitle: "Entre para continuar",
    signGatePlainLine: "Salve lugares, reserve mesas e ganhe ofertas.",
  },
};

/** Any language tag as one of the three ("es", "es-MX" read Spanish; "pt",
 *  "pt-BR" Portuguese; anything else, or none, English). */
export function placeProfileLocaleOf(locale: string | null | undefined): PlaceProfileLocale {
  if (locale === "es-MX" || locale === "pt-BR" || locale === "en") return locale;
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return base === "es" ? "es-MX" : base === "pt" ? "pt-BR" : "en";
}

/** One sentence of the catalog in `locale` (MESITA-5923), outside React: the
 *  shared word modules (lib/credits-help.ts, lib/offers.ts) and the phone
 *  read it; components call usePlaceProfileT. A sentence with amounts names
 *  them in braces and the caller hands them over. */
export function placeProfileWord(
  locale: string | null | undefined,
  key: PlaceProfileCatalogKey,
  values?: Readonly<Record<string, string | number>>,
): string {
  const words = PLACE_PROFILE_CATALOGS[placeProfileLocaleOf(locale)][key] ?? PLACE_PROFILE_CATALOGS.en[key];
  return values ? words.replace(/\{(\w+)\}/g, (slot, name: string) => (values[name] === undefined ? slot : String(values[name]))) : words;
}
