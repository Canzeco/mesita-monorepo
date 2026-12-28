# Offers

Offers are what a place puts on sale for guests to prepay: today the three vouchers, Small, Medium and Big, each its own switch. The catalog and its prices are the same at every place and belong to Mesita ([Vouchers](../vouchers/README.md)); the place decides only which vouchers are on. Setup ends with Small and Medium on and Big off ([Turning offers on](turning-offers-on.md#the-switches)). Pay Bill (paying the bill through Mesita at the table) and Bids sit beside them on the same page as switches of their own.

There are two sides. **The owner** switches offers on in Business › Payments, once Stripe charges and the Merchant account is signed; the signature brings the credit to sell, so a voucher sells as soon as it is on. Mesita can switch a place's vouchers or Pay Bill off above the owner. **The guest** reads one offer per place, built on the server: which vouchers sell now, why the others do not, their prices and credit, the guest's balance there and how much credit the place has left to sell. Every surface (the place card, the Pay tab's lists, the place screen and its Offers page) reads that one answer and computes nothing.

The key words: **on sale** (a voucher a guest can buy here now), the **reason** a voucher is not (`off`, `stripe`, `paused`, `no_line`, `limit`), **Sold out** (the voucher's face value no longer fits the place's available credit), **Not available** (the place cannot sell at all yet), and **Mesita's override** (`admin_vouchers_off`, `admin_pay_off`).

## Topics

- [Turning offers on](turning-offers-on.md)
- [The Offers page](the-offers-page.md)
