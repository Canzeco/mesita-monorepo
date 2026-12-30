// THE CATALOG (MESITA-5148: "pick a translation library, add an es-MX
// catalog, and start with these two labels"). place-profile has no i18n
// library of its own (Rules §2: it stays a plain React package, so the Next
// hosts that import it, web-business among them, never gain a
// dependency they didn't ask for) — just this flat key/value map per locale,
// read by the hook in ./index.tsx. Add a key here, in every locale, when a
// screen needs one; nothing here switches the active locale by itself.

// TWO LOCALES (MESITA-5734; Portuguese left in MESITA-7237): English and Spanish,
// the host passing the guest's one through PlaceProfileI18nProvider.
export type PlaceProfileLocale = "en" | "es-MX";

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
  // THE PLACE SCREEN (MESITA-5822): its explanations, hints, empty states
  // and errors. Buttons, tiles, tab names, box titles and product names stay
  // English words in the components (Pato, 2026-12-04: only explanations and
  // longer text are translated); the place's own data (name, menu, reviews,
  // description) is never translated. A key missing in one locale fails
  // `place-profile · typecheck`, the Record below being total.
  | "noActivityTitle"
  | "noActivityLine"
  | "noReviewsTitle"
  | "noReviewsLine"
  | "reviewsNamesHidden"
  | "offReserve"
  | "offOffers"
  | "prepayPaused"
  | "createFailedTitle"
  | "smartMenu"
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
  | "priceChanged"
  | "bankDeclined"
  | "soldOutAll"
  | "offersLoadFailed"
  | "retry"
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
  // phone. Lock words, buttons and product names (Pay, Get, Prepay,
  // Small, Medium, Big, Sold out, Processing) stay English.
  | "inPersonTitle"
  | "inPersonText"
  | "creditsFooter"
  // WHO OWES THE CREDIT (Pato, 2026-12-17, MESITA-7246): the restaurant sells
  // it and must honor it, never Mesita. Said before any payment.
  | "creditsOwedBy"
  // THE CREDITS ROW (MESITA-6380): the guest's spendable credit here as a
  // reason to come back, and a pending bonus with the time it lands.
  | "creditsHere"
  | "creditsBonusAt"
  | "creditsBonusSoon"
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
  | "faqOwedQ"
  | "faqOwedA"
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
  | "lockOff"
  | "lockPaused"
  | "lockGuestFull"
  | "lockNotHere"
  | "waitNow"
  | "waitHour"
  | "waitHours"
  | "waitMinute"
  | "waitMinutes"
  | "cardNow"
  | "cardLater"
  | "cardBonus"
  | "payOnly"
  | "splitUseNow"
  | "splitBonus"
  | "placeCredit"
  | "placeCreditAt"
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
  // THE OPEN STATE (MESITA-6456): the summary's facts row and the Hours
  // box's Now row, in the phone's words (apps/mobile place.hours.*). The
  // home card's "Open · until" stays English, as the phone's card does.
  | "stateOpen"
  | "stateClosed"
  | "stateOpenUntil"
  | "stateClosedUntil"
  // The skeleton's spoken line (sr-only).
  | "loadingPlace"
  // SHORT WORDS (MESITA-7427): buttons, titles, tabs and spoken labels, the
  // same English word in both languages until an admin changes one.
  | "wordShowMore"
  | "wordNoProfilePhoto"
  | "wordPhotoOf"
  | "wordBack"
  | "wordMoreOptions"
  | "wordMesitaPremier"
  | "wordPhoto"
  | "wordPreviousPhoto"
  | "wordNextPhoto"
  | "wordLiked"
  | "wordLike"
  | "wordMaps"
  | "wordContact"
  | "wordShare"
  | "wordMore"
  | "wordBooked"
  | "wordBooking"
  | "wordOpensCredits"
  | "wordPaid"
  | "wordDone"
  | "wordLocation"
  | "wordMapOf"
  | "wordAskUber"
  | "wordHours"
  | "wordNow"
  | "wordPhotos"
  | "wordCancel"
  | "wordGotIt"
  | "wordHowItWorks"
  | "wordClose"
  | "wordCredits"
  | "wordGet"
  | "wordGetMore"
  | "wordOffer"
  | "wordPopularTimes"
  | "wordDay"
  | "wordBusiest"
  | "wordOffers"
  | "wordSoldOut"
  | "wordPayingWithEndingChangeCard"
  | "wordPayingWithEnding"
  | "wordAboutThisPlace"
  | "wordStarsOnGoogle"
  | "wordNewest"
  | "wordBest"
  | "wordWorst"
  | "wordLeaveAReviewOnGoogle"
  | "wordReviews"
  | "wordSortReviews"
  | "wordOverview"
  | "wordSocial"
  | "wordMenu"
  | "wordPlaceSections"
  | "wordTags"
  | "wordMesitaViews"
  | "wordMesitaLikes"
  | "wordStats"
  | "wordProximity"
  | "wordPremier"
  | "wordTiming"
  | "wordFinal"
  | "wordScore"
  | "wordPhone"
  | "wordLinks"
  | "wordSmallBonus"
  | "wordSmall"
  | "wordMediumBonus"
  | "wordMedium"
  | "wordBigBonus"
  | "wordBig"
  | "wordSpecialSmall"
  | "wordSpecialBig"
  | "specialLeft"
  | "specialLeftOne"
  | "wordWebsite"
  | "wordOutOf5Stars"
  | "wordReadMore"
  | "wordOpenInMaps"
  | "wordSmartMenu"
  | "wordFromGoogle"
  | "wordDirections"
  | "wordBuyCredits"
  | "wordBidCredits"
  | "wordBuyLoading"
  | "wordBidSpoken"
  | "wordPartner"
  | "wordKindOfPlace"
  | "wordBid"
  | "wordPrepayAtSpoken"
  | "wordBidAtSpoken"
  | "wordBuyBonus"
  | "wordBidBonus"
  | "wordBuyBonusSpoken"
  | "wordBidBonusSpoken"
  | "wordReserve"
  | "wordYourTable"
  | "wordReserveATable"
  | "wordPctBonus"
  | "wordPrepay"
  | "wordBonus"
  | "wordOffersAt"
  | "wordPrepayUpTo"
  | "wordProcessing"
  | "wordTheRestaurant";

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
    noActivityTitle: "No activity here",
    noActivityLine: "Who viewed and liked this place shows here.",
    noReviewsTitle: "No reviews yet",
    noReviewsLine: "Reviews of this place will show up here.",
    reviewsNamesHidden: "Names hidden for privacy",
    offReserve: "This place doesn't offer reservations.",
    offOffers: "This place has no offers right now.",
    prepayPaused: "Prepay is paused for a moment. Try again soon.",
    createFailedTitle: "Couldn't create this profile",
    smartMenu: "Table orders and takeaway orders. Coming soon.",
    creditsHowTitle: "How credits work",
    creditsHowLead: "Prepay at this place and get a bonus to spend on your visits here.",
    prepayHowTitle: "How Prepay works",
    prepayHowLead: "Prepay now and get a bonus to spend here on your next visits.",
    prepayStepPay: "Tap it, then pay.",
    prepayStepGet: "What you paid is in your Wallet right away, as credits to spend here.",
    prepayStepWait: "Nothing to do. Your bonus lands by itself.",
    prepayStepBonus: "Your bonus is added: {get} in credits from the {pay} you paid.",
    prepaySceneWait: "Wait {wait}",
    waitSpanHour: "1 hour",
    waitSpanHours: "{n} hours",
    waitSpanMinute: "1 minute",
    waitSpanMinutes: "{n} minutes",
    prepayHowNote:
      "You can buy any voucher again, while the place has credit left to sell. To spend your credit, open Pay and show your QR to your waiter: it pays any bill at this place, never the tip, and never expires. You can also send it to a friend as a gift.",
    priceChanged: "Prices here changed. Check the new amounts.",
    bankDeclined: "Your bank didn't approve the payment.",
    soldOutAll: "This place has sold all its credit for now.",
    offersLoadFailed: "Couldn't load the offers.",
    retry: "Retry",
    cardsLoadFailed: "Couldn't load your cards",
    confirmTitle: "Confirm your purchase",
    confirmPayNow: "You pay now",
    confirmCreditNow: "Credit, ready now",
    placeFullTitle: "Full for now",
    placeFullLine: "{name} can't give out this much credit right now. You weren't charged. Try a smaller one, or come back later.",
    receiptConfirmingTitle: "Confirming your payment",
    receiptConfirmingLine: "Your bank is confirming it. Your credits show once it does.",
    receiptYouPaid: "You paid",
    receiptCard: "Card",
    receiptDate: "Date",
    receiptReadyNow: "Ready now",
    receiptYouGet: "You get",
    receiptBonusAt: "Bonus lands at {time}",
    receiptBonusLater: "Bonus {wait}",
    inPersonTitle: "In person, with the Mesita app",
    inPersonText:
      "Credits are for visits at the place, and you pay with them only in the Mesita app: open Pay Bill and show your QR to your waiter. They don't work in Uber Eats, DoorDash, Rappi or any other delivery app.",
    creditsFooter: "Credits work only here, in person, with the Mesita app, and never expire.",
    creditsOwedBy: "{place} sells these credits and must honor them. Mesita doesn't sell them or owe them.",
    creditsHere: "You have {amount} here",
    creditsBonusAt: "+{amount} bonus ready at {time}",
    creditsBonusSoon: "+{amount} bonus on its way",
    ruleBuyTitle: "Buy credits",
    ruleBuyText: "Pick an offer and pay. What you pay is yours to use right away.",
    ruleBonusTitle: "Get your bonus",
    ruleBonusText: "Your bonus lands 3 hours later, by itself.",
    ruleTableTitle: "Pay at the table",
    ruleTableText: "Open Pay Bill and show your QR to your waiter. Credits pay any bill at this place, never the tip.",
    ruleExpireTitle: "Never expire",
    ruleExpireText: "Credits stay on your Loyalty Card until you use them.",
    ruleGiftTitle: "Send a gift",
    ruleGiftText: "Tap Send Gift to share a link. The first friend who accepts it gets the credit.",
    answerNo: "No.",
    faqWhatQ: "What are credits?",
    faqWhatA: "Money you prepay at one place, plus a bonus. You spend them on your bills at that place only.",
    faqOwedQ: "Who is responsible for my credits?",
    faqOwedA: "The place. It sells you the credits, receives your money and must honor them. Mesita is the app: it doesn't sell the credits or owe them.",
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
    faqGiftA: "Yes. On the place's Loyalty Card, tap Send Gift and share the link. The first person who accepts it gets the credit. Until then, you can take it back.",
    faqRefundQ: "Can I get a refund?",
    faqRefundA: "Ask the place, or write to us from Contact. A refunded purchase takes back its credits and bonus. Refunds show in Settings › Refunds.",
    faqVerifiedQ: "What does Verified mean on Instagram?",
    faqVerifiedA:
      "Verified means you proved the handle is yours by sending us a one-time code from that account. Not verified means it's saved but not checked.",
    faqAddQ: "How do I add a place?",
    faqAddA: "Tap Add a place on Home or Search and find it. An AI builds its profile from the web. If adding costs something, you see the price before you pay.",
    lockOff: "Not available",
    lockPaused: "Paused for now",
    lockGuestFull: "Over what you can hold here",
    lockNotHere: "Not at this place yet",
    waitNow: "now",
    waitHour: "in 1 hour",
    waitHours: "in {n} hours",
    waitMinute: "in 1 minute",
    waitMinutes: "in {n} minutes",
    cardNow: "Get {amount} right now",
    cardLater: "Get {amount} in {wait}",
    cardBonus: "Bonus",
    payOnly: "Pay {pay}",
    splitUseNow: "{amount} to use now",
    splitBonus: "+{amount} bonus {wait}",
    placeCredit: "{available} left to sell here",
    placeCreditAt: "{place} has {available} left to sell",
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
    stateOpen: "Open",
    stateClosed: "Closed",
    stateOpenUntil: "Open until {time}",
    stateClosedUntil: "Closed until {time}",
    loadingPlace: "Loading place",
    // Short words (MESITA-7427).
    wordShowMore: "Show more",
    wordNoProfilePhoto: "No profile photo",
    wordPhotoOf: "{name}, photo {number} of {total}",
    wordBack: "Back",
    wordMoreOptions: "More options",
    wordMesitaPremier: "Mesita Premier",
    wordPhoto: "Photo",
    wordPreviousPhoto: "Previous photo",
    wordNextPhoto: "Next photo",
    wordLiked: "Liked",
    wordLike: "Like",
    wordMaps: "Maps",
    wordContact: "Contact",
    wordShare: "Share",
    wordMore: "More",
    wordBooked: "Booked",
    wordBooking: "Booking",
    wordOpensCredits: "{here}. Opens Credits.",
    wordPaid: "Paid",
    wordDone: "Done",
    wordLocation: "Location",
    wordMapOf: "Map of {name}",
    wordAskUber: "Ask Uber",
    wordHours: "Hours",
    wordNow: "Now",
    wordPhotos: "Photos",
    wordCancel: "Cancel",
    wordGotIt: "Got it",
    wordHowItWorks: "How it works",
    wordClose: "Close",
    wordCredits: "Credits",
    wordGet: "Get {pay}",
    wordGetMore: "Get {bonus} more",
    wordOffer: "Offer",
    wordPopularTimes: "Popular times",
    wordDay: "Day",
    wordBusiest: "Busiest",
    wordOffers: "Offers",
    wordSoldOut: "Sold out",
    wordPayingWithEndingChangeCard: "Paying with {label} ending {last4}. Change card",
    wordPayingWithEnding: "Paying with {label} ending {last4}",
    wordAboutThisPlace: "About this place",
    wordStarsOnGoogle: "stars on Google",
    wordNewest: "Newest",
    wordBest: "Best",
    wordWorst: "Worst",
    wordLeaveAReviewOnGoogle: "Leave a review on Google",
    wordReviews: "Reviews",
    wordSortReviews: "Sort reviews",
    wordOverview: "Overview",
    wordSocial: "Social",
    wordMenu: "Menu",
    wordPlaceSections: "Place sections",
    wordTags: "Tags",
    wordMesitaViews: "Mesita Views",
    wordMesitaLikes: "Mesita Likes",
    wordStats: "Stats",
    wordProximity: "Proximity",
    wordPremier: "Premier",
    wordTiming: "Timing",
    wordFinal: "Final",
    wordScore: "Score",
    wordPhone: "Phone",
    wordLinks: "Links",
    wordSmallBonus: "Small Bonus",
    wordSmall: "Small",
    wordMediumBonus: "Medium Bonus",
    wordMedium: "Medium",
    wordBigBonus: "Big Bonus",
    wordBig: "Big",
    wordSpecialSmall: "Special Small",
    wordSpecialBig: "Special Big",
    specialLeft: "{count} left",
    specialLeftOne: "1 left",
    wordWebsite: "Website",
    wordOutOf5Stars: "{rating} out of 5 stars",
    wordReadMore: "Read more",
    wordOpenInMaps: "Open {place} in Google Maps",
    wordSmartMenu: "Smart Menu",
    wordFromGoogle: "From Google",
    wordDirections: "Directions in Google Maps",
    wordBuyCredits: "Buy Credits",
    wordBidCredits: "Bid Credits",
    wordBuyLoading: "Buy Credits, loading",
    wordBidSpoken: "Bid Credits: name an amount and let places compete with a bonus",
    wordPartner: "Partner",
    wordKindOfPlace: "Kind of place",
    wordBid: "Bid",
    wordPrepayAtSpoken: "Prepay at {place}, up to {pct}% bonus",
    wordBidAtSpoken: "Bid at {place}, up to {pct}% bonus",
    // The phone's bonus button; the web says Prepay and Bid (MESITA-8176).
    wordBuyBonus: "Buy Bonus",
    wordBidBonus: "Bid Bonus",
    wordBuyBonusSpoken: "Buy Credits at {place}, up to {pct}% bonus",
    wordBidBonusSpoken: "Bid Credits at {place}, up to {pct}% bonus",
    wordReserve: "Reserve",
    wordYourTable: "Your table here: {state}, {when}. Opens Reserve.",
    wordReserveATable: "Reserve a table",
    wordPctBonus: "+{pct}% Bonus",
    wordPrepay: "Prepay",
    wordBonus: "Bonus",
    wordOffersAt: "Offers at {place}: {offers}",
    wordPrepayUpTo: "Prepay up to",
    wordProcessing: "Processing",
    wordTheRestaurant: "The restaurant",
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
    noActivityTitle: "Aún no hay actividad",
    noActivityLine: "Aquí aparece a quién le gustó este lugar y quién lo vio.",
    noReviewsTitle: "Aún no hay reseñas",
    noReviewsLine: "Las reseñas de este lugar aparecerán aquí.",
    reviewsNamesHidden: "Nombres ocultos por privacidad",
    offReserve: "Este lugar no acepta reservaciones.",
    offOffers: "Este lugar no tiene ofertas por ahora.",
    prepayPaused: "Prepay está en pausa por un momento. Inténtalo de nuevo pronto.",
    createFailedTitle: "No se pudo crear este perfil",
    smartMenu: "Pedidos en la mesa y para llevar. Muy pronto.",
    creditsHowTitle: "Cómo funcionan los créditos",
    creditsHowLead: "Haz Prepay en este lugar y recibe un bono para gastar en tus visitas aquí.",
    prepayHowTitle: "Cómo funciona Prepay",
    prepayHowLead: "Haz Prepay ahora y recibe un bono para gastar aquí en tus próximas visitas.",
    prepayStepPay: "Tócala y paga.",
    prepayStepGet: "Lo que pagaste queda en tu Wallet al instante, como créditos para gastar aquí.",
    prepayStepWait: "No tienes que hacer nada. Tu bono llega solo.",
    prepayStepBonus: "Se suma tu bono: {get} en créditos por los {pay} que pagaste.",
    prepaySceneWait: "Espera {wait}",
    waitSpanHour: "1 hora",
    waitSpanHours: "{n} horas",
    waitSpanMinute: "1 minuto",
    waitSpanMinutes: "{n} minutos",
    prepayHowNote:
      "Puedes volver a comprar cualquier voucher mientras el lugar tenga crédito para vender. Para usar tu crédito, abre Pay y muestra tu QR a tu mesero: paga cualquier cuenta en este lugar, nunca la propina, y nunca vence. También puedes enviarlo a un amigo como regalo.",
    priceChanged: "Los precios aquí cambiaron. Revisa los nuevos montos.",
    bankDeclined: "Tu banco no aprobó el pago.",
    soldOutAll: "Este lugar vendió todo su crédito por ahora.",
    offersLoadFailed: "No se pudieron cargar las ofertas.",
    retry: "Reintentar",
    cardsLoadFailed: "No se pudieron cargar tus tarjetas",
    confirmTitle: "Confirma tu compra",
    confirmPayNow: "Pagas ahora",
    confirmCreditNow: "Crédito, listo ya",
    placeFullTitle: "Lleno por ahora",
    placeFullLine: "{name} no puede dar tanto crédito en este momento. No se te cobró. Prueba con uno más pequeño o vuelve más tarde.",
    receiptConfirmingTitle: "Confirmando tu pago",
    receiptConfirmingLine: "Tu banco lo está confirmando. Tus créditos aparecen en cuanto lo haga.",
    receiptYouPaid: "Pagaste",
    receiptCard: "Tarjeta",
    receiptDate: "Fecha",
    receiptReadyNow: "Listo ya",
    receiptYouGet: "Recibes",
    receiptBonusAt: "El bono llega a las {time}",
    receiptBonusLater: "Bono {wait}",
    inPersonTitle: "En persona, con la app de Mesita",
    inPersonText:
      "Los créditos son para visitas en el lugar, y solo pagas con ellos en la app de Mesita: abre Pay Bill y muestra tu QR a tu mesero. No funcionan en Uber Eats, DoorDash, Rappi ni en ninguna otra app de entregas.",
    creditsFooter: "Los créditos solo funcionan aquí, en persona, con la app de Mesita, y nunca vencen.",
    creditsOwedBy: "{place} vende estos créditos y debe respetarlos. Mesita no los vende ni los debe.",
    creditsHere: "Tienes {amount} aquí",
    creditsBonusAt: "+{amount} de bono listo a las {time}",
    creditsBonusSoon: "+{amount} de bono en camino",
    ruleBuyTitle: "Compra créditos",
    ruleBuyText: "Elige una oferta y paga. Lo que pagas es tuyo para usarlo de inmediato.",
    ruleBonusTitle: "Recibe tu bono",
    ruleBonusText: "Tu bono llega 3 horas después, solo.",
    ruleTableTitle: "Paga en la mesa",
    ruleTableText: "Abre Pay Bill y muestra tu QR a tu mesero. Los créditos pagan cualquier cuenta en este lugar, nunca la propina.",
    ruleExpireTitle: "Nunca vencen",
    ruleExpireText: "Los créditos se quedan en tu Loyalty Card hasta que los uses.",
    ruleGiftTitle: "Envía un regalo",
    ruleGiftText: "Toca Send Gift para compartir un enlace. El primer amigo que lo acepte recibe el crédito.",
    answerNo: "No.",
    faqWhatQ: "¿Qué son los créditos?",
    faqWhatA: "Dinero que prepagas en un lugar, más un bono. Los gastas solo en tus cuentas de ese lugar.",
    faqOwedQ: "¿Quién responde por mis créditos?",
    faqOwedA: "El lugar. Te vende los créditos, recibe tu dinero y debe respetarlos. Mesita es la app: no vende los créditos ni los debe.",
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
    faqGiftA: "Sí. En la Loyalty Card del lugar, toca Send Gift y comparte el enlace. La primera persona que lo acepte recibe el crédito. Hasta entonces, puedes recuperarlo.",
    faqRefundQ: "¿Puedo pedir un reembolso?",
    faqRefundA: "Pregúntale al lugar o escríbenos desde Contact. Una compra reembolsada retira sus créditos y su bono. Los reembolsos aparecen en Settings › Refunds.",
    faqVerifiedQ: "¿Qué significa Verified en Instagram?",
    faqVerifiedA:
      "Verified significa que demostraste que la cuenta es tuya enviándonos un código de un solo uso desde ella. Not verified significa que está guardada pero sin comprobar.",
    faqAddQ: "¿Cómo agrego un lugar?",
    faqAddA: "Toca Add a place en Home o Search y búscalo. Una IA arma su perfil con lo que hay en la web. Si agregarlo cuesta algo, ves el precio antes de pagar.",
    lockOff: "No disponible",
    lockPaused: "En pausa por ahora",
    lockGuestFull: "Pasa de lo que puedes tener aquí",
    lockNotHere: "Aún no en este lugar",
    waitNow: "ahora",
    waitHour: "en 1 hora",
    waitHours: "en {n} horas",
    waitMinute: "en 1 minuto",
    waitMinutes: "en {n} minutos",
    cardNow: "Recibe {amount} ahora",
    cardLater: "Recibe {amount} en {wait}",
    cardBonus: "Bono",
    payOnly: "Pay {pay}",
    splitUseNow: "{amount} para usar ya",
    splitBonus: "+{amount} de bono {wait}",
    placeCredit: "Quedan {available} a la venta aquí",
    placeCreditAt: "{place} tiene {available} a la venta",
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
    stateOpen: "Abierto",
    stateClosed: "Cerrado",
    stateOpenUntil: "Abierto hasta las {time}",
    stateClosedUntil: "Cerrado hasta las {time}",
    loadingPlace: "Cargando el lugar",
    // Short words (MESITA-7427).
    wordShowMore: "Show more",
    wordNoProfilePhoto: "No profile photo",
    wordPhotoOf: "{name}, photo {number} of {total}",
    wordBack: "Back",
    wordMoreOptions: "More options",
    wordMesitaPremier: "Mesita Premier",
    wordPhoto: "Photo",
    wordPreviousPhoto: "Previous photo",
    wordNextPhoto: "Next photo",
    wordLiked: "Liked",
    wordLike: "Like",
    wordMaps: "Maps",
    wordContact: "Contact",
    wordShare: "Share",
    wordMore: "More",
    wordBooked: "Booked",
    wordBooking: "Booking",
    wordOpensCredits: "{here}. Opens Credits.",
    wordPaid: "Paid",
    wordDone: "Done",
    wordLocation: "Location",
    wordMapOf: "Map of {name}",
    wordAskUber: "Ask Uber",
    wordHours: "Hours",
    wordNow: "Now",
    wordPhotos: "Photos",
    wordCancel: "Cancelar",
    wordGotIt: "Got it",
    wordHowItWorks: "How it works",
    wordClose: "Close",
    wordCredits: "Credits",
    wordGet: "Get {pay}",
    wordGetMore: "Get {bonus} more",
    wordOffer: "Offer",
    wordPopularTimes: "Popular times",
    wordDay: "Day",
    wordBusiest: "Busiest",
    wordOffers: "Offers",
    wordSoldOut: "Sold out",
    wordPayingWithEndingChangeCard: "Paying with {label} ending {last4}. Change card",
    wordPayingWithEnding: "Paying with {label} ending {last4}",
    wordAboutThisPlace: "About this place",
    wordStarsOnGoogle: "stars on Google",
    wordNewest: "Newest",
    wordBest: "Best",
    wordWorst: "Worst",
    wordLeaveAReviewOnGoogle: "Leave a review on Google",
    wordReviews: "Reviews",
    wordSortReviews: "Sort reviews",
    wordOverview: "Overview",
    wordSocial: "Social",
    wordMenu: "Menu",
    wordPlaceSections: "Place sections",
    wordTags: "Tags",
    wordMesitaViews: "Mesita Views",
    wordMesitaLikes: "Mesita Likes",
    wordStats: "Stats",
    wordProximity: "Proximity",
    wordPremier: "Premier",
    wordTiming: "Timing",
    wordFinal: "Final",
    wordScore: "Score",
    wordPhone: "Phone",
    wordLinks: "Links",
    wordSmallBonus: "Small Bonus",
    wordSmall: "Small",
    wordMediumBonus: "Medium Bonus",
    wordMedium: "Medium",
    wordBigBonus: "Big Bonus",
    wordBig: "Big",
    wordSpecialSmall: "Special Small",
    wordSpecialBig: "Special Big",
    specialLeft: "Quedan {count}",
    specialLeftOne: "Queda 1",
    wordWebsite: "Website",
    wordOutOf5Stars: "{rating} out of 5 stars",
    wordReadMore: "Read more",
    wordOpenInMaps: "Abrir {place} en Google Maps",
    wordSmartMenu: "Smart Menu",
    wordFromGoogle: "De Google",
    wordDirections: "Cómo llegar en Google Maps",
    wordBuyCredits: "Buy Credits",
    wordBidCredits: "Bid Credits",
    wordBuyLoading: "Buy Credits, loading",
    wordBidSpoken: "Bid Credits: name an amount and let places compete with a bonus",
    wordPartner: "Partner",
    wordKindOfPlace: "Tipo de lugar",
    wordBid: "Bid",
    wordPrepayAtSpoken: "Prepay en {place}, hasta {pct}% de bono",
    wordBidAtSpoken: "Bid en {place}, hasta {pct}% de bono",
    wordBuyBonus: "Buy Bonus",
    wordBidBonus: "Bid Bonus",
    wordBuyBonusSpoken: "Buy Credits en {place}, hasta {pct}% de bono",
    wordBidBonusSpoken: "Bid Credits en {place}, hasta {pct}% de bono",
    wordReserve: "Reserve",
    wordYourTable: "Your table here: {state}, {when}. Opens Reserve.",
    wordReserveATable: "Reservar una mesa",
    wordPctBonus: "+{pct}% Bonus",
    wordPrepay: "Prepay",
    wordBonus: "Bonus",
    wordOffersAt: "Offers at {place}: {offers}",
    wordPrepayUpTo: "Prepay up to",
    wordProcessing: "Processing",
    wordTheRestaurant: "El restaurante",
  },
};

/** Any language tag as one of the two ("es", "es-MX" read Spanish;
 *  anything else, or none, English). */
export function placeProfileLocaleOf(locale: string | null | undefined): PlaceProfileLocale {
  const base = (locale ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return base === "es" ? "es-MX" : "en";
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
