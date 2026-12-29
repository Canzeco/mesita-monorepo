# The store listings

The texts Pato pastes into App Store Connect and the Play Console before the first submission ([Cutting a store release](environments-builds-release.md#cutting-a-store-release)), and the answers to the stores' payment questions. English is the primary listing and Spanish (Mexico) the second, on both stores.

## Rules every version keeps

- The name is "Mesita". The subtitle and the first line of the description say Beta, never alpha, until Pato drops the Beta tag from the app.
- The product words stay English in every language, as the glossary keeps them: Buy Credits, Pay Bill, Reservations, Tickets, Credits.
- No amount appears. Voucher prices and bonuses are configuration ([Vouchers](../vouchers/README.md)), so a number in a listing would go stale without a review. If one is ever added, it carries its currency (MX$, US$).
- No listing text names, sells or points to Premier or Mesita One, on either store ([What the stores let the phone app sell](store-rules.md)).
- Screenshots need the current production build.

Limits: App Store name and subtitle 30 characters, promotional text 170, keywords 100, description 4,000; Google Play title 30, short description 80, full description 4,000. Every text below fits.

## English

- **Name / Title:** Mesita
- **App Store subtitle:** Beta · Restaurant credits
- **App Store promotional text:** Mesita Beta is open in Monterrey. Buy Credits at the restaurants you love, get bonus credit on top, and pay your bill from your phone.
- **App Store keywords:** restaurants,credits,prepay,pay bill,reservations,bookings,monterrey,dining,vouchers,food
- **Google Play short description:** Mesita Beta: buy restaurant credits, pay your bill and book a table.

**Description (both stores):**

> Mesita Beta: the app for eating out at the places you love, while we build it with our first restaurants.
>
> Buy Credits: buy a voucher at a restaurant and get bonus credit on top. Your credits wait in your Wallet and are spent on food at that place.
>
> Pay Bill: at the table, open Pay Bill and show your QR. The waiter sends you the bill, you check it and pay with your credits.
>
> Reservations: ask for a table and Mesita's AI agent calls the restaurant for you. You see the answer in Tickets, and Mesita tells you if the restaurant cancels or asks to change your table.
>
> Discover: in Me, Home and Search show the restaurants near you, with their photos, hours and offers.
>
> Run a restaurant? Get Mesita Business to see your visits, your vouchers and your team.
>
> Credits are paid by card through Stripe and are spent in person, on food and drink at the restaurant that sold them.

## Español (México)

- **Nombre / Título:** Mesita
- **Subtítulo App Store:** Beta · Créditos para comer
- **Texto promocional App Store:** Mesita Beta ya está en Monterrey. Usa Buy Credits en tus restaurantes favoritos, recibe crédito de regalo y paga tu cuenta desde tu teléfono.
- **Palabras clave App Store:** restaurantes,créditos,prepago,pagar cuenta,reservas,reservaciones,monterrey,comer,vouchers
- **Descripción corta Google Play:** Mesita Beta: compra créditos, paga tu cuenta y reserva en restaurantes.

**Descripción (ambas tiendas):**

> Mesita Beta: la app para comer fuera en los lugares que te gustan, mientras la construimos con nuestros primeros restaurantes.
>
> Buy Credits: compra un voucher en un restaurante y recibe crédito de regalo encima. Tus créditos te esperan en tu Wallet y se gastan en comida en ese lugar.
>
> Pay Bill: en la mesa, abre Pay Bill y muestra tu QR. El mesero te manda la cuenta, la revisas y pagas con tus créditos.
>
> Reservations: pide una mesa y el agente de IA de Mesita llama al restaurante por ti. Ves la respuesta en Tickets, y Mesita te avisa si el restaurante cancela o pide cambiar tu mesa.
>
> Descubre: Home y Search te muestran los restaurantes cerca de ti, con sus fotos, horarios y ofertas.
>
> ¿Tienes un restaurante? Descarga Mesita Business para ver tus visitas, tus vouchers y tu equipo.
>
> Los créditos se pagan con tarjeta a través de Stripe y se gastan en persona, en comida y bebida en el restaurante que los vendió.

## The payment answers

What the store forms ask, answered as [What the stores let the phone app sell](store-rules.md) records:

- **App Store, in-app purchases:** none. Credits are goods and services consumed outside the app, paid by Stripe (guideline 3.1.3(e)). Review notes say so in one line: "Credits are spent in person on food at the restaurant that sold them; they are paid by card through Stripe under 3.1.3(e). The app sells no digital content or subscription." **That last sentence does not match the app:** it opens Stripe Checkout for Premier's Upgrade and a paid Add a place, and for Mesita One once it is turned on. Pato decides before submitting: move those three out of the app, sell them by in-app purchase, or change the note.
- **Google Play, Payments policy:** credits are physical goods and services, outside Google Play billing (section 3). The app offers no digital feature for sale, so no Play billing product exists.
- **Both:** these answers cover credits only. The app also offers Premier's Upgrade and a paid Add a place (and Mesita One, once on) through Stripe Checkout, which the answers above do not match; that is the open risk in [What the stores let the phone app sell](store-rules.md), to settle before submitting.
