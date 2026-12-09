# Apps and tabs

- **Guest app** — `apps/mobile`, the phone app (the web one at `consumer.mesita.ai` was deleted, MESITA-6289), five tabs: **Home · Search · Pay · Bookings · Me** (a visitor sees **Home · Search · Sign**). Home and Search find places; **Pay** opens on two tiles, **Buy Credits** and **Pay Bill**, over the guest's Wallet; **Bookings** holds reservations; **Me** holds nine cells (MESITA-6331, MESITA-6340): **Profile · Plan**, **Instagram · Phone**, **Notifications · Tickets**, **Liked · Settings**, then **Referrals** across the last row, and under them the Switch to Business button. There is no Welcome cell and no Method cell (Docs › Identity › [Me](../identity/me.md)). Support (terms and privacy) is a group on Settings. The member number (`consumers.code`) is not printed in the app. The `/pay` route and the `prepay` keys keep their names
- **Business Console** — `business.mesita.ai`, the place's console, one place at a time, for owners and editors. Its place pages: **Profile · General · Premier · Reservations · Offers · Credit · Settings · All**, **Monitor** (**Customers · Views · Visits · Vouchers · Gifts · Payments · Payouts**), and **Onboard** behind its switch
- **Admin console** — `admin.mesita.ai`, Mesita's own, for Mesita staff
- **Partners site** — `partners.mesita.ai`, gone: the program is Me › Partners in the guest app (MESITA-6280)
- **Waiter page** — `service.mesita.ai` (above)
- **Landing** — `mesita.ai`
- **place screen** — the one screen every app renders for a place (`packages/place-profile`): Reserve, Offers and Pay Bill show where they work
