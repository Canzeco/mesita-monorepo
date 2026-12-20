# Products

What Mesita sells, in two layers: a **solution** is what a guest or a place receives, and a **module** is the product that delivers it. A solution takes two words, a module one. The words are set on the landing page (`apps/web-landing/src/components/landing/solutions.ts` and `words.ts`), which says what Core says.

- **Consumer Solutions** — what a guest receives. Three: **Global Discovery** (decide where to go out: every restaurant, café and bar in the city, [Discovery](../discovery/README.md)) · **Discount Credits** (Spanish **Créditos con Descuento**: pay ahead and eat for less) · **Reservations Agent** (Mesita's voice agent phones the place to book, [Reservations](../reservations/README.md)).
- **Discount Credits' three ways** — **Buy Credits** (a voucher, Small or Big, at a fixed bonus, [Vouchers](../vouchers/README.md)) · **Bid Credits** (offer to prepay at several places; the first to accept is paid, [Bids](../bids/README.md)) · **Gift Credits** (send part of your credit to a friend as a link, [Gifts](../gifts/README.md)). On a place screen the two buttons read **Buy Credits** and **Bid Credits**.
- **Restaurant Solutions** — what a place receives. Two: **Global Discovery** (fill more tables, with new guests and returning ones) · **Prepaid Sales** (get paid before the meal: vouchers and bids).
- **Restaurant Modules** — the products that deliver them, one word each, in this order: **Profile · Premier · Reservations · Payments · Credits · Vouchers · Checkout · Customers**. There is no Team module. A voucher is a switch inside the Vouchers module, not a module.
- **Reservations Agent and the place** — a solution for guests and a module for places, never a place solution: a place cannot buy it, only switch it off.
