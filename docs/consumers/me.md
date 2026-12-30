# Me

Me is the last tab of both guest apps, where a guest sees and runs their own account. This page is Mesita's; [Mesita Wallet's](#in-mesita-wallet) has fewer cells. Signed out there is no bar. It has no title (Pato, MESITA-7168): it shows the identity card and a grid of nine cells. The screen is `apps/mobile/shared/src/features/settings/screens/me-screen.tsx`; its routes are under `apps/mobile/consumer/src/app/(tabs)/me/`.

## The top card

One full-width white card with a hairline, everything centred (Pato's sketch, MESITA-7152): a large round photo, then the name and Instagram as two full-width grey rows of the same size. Each is its own tap target:

- **The photo** opens the phone's photo picker and uploads at once ([The account](the-account.md#the-photo)). The picked photo shows immediately; a failed upload puts the old one back. No photo shows the name's initial; a small camera badge sits on it.
- **The name** (the first name, else the full name, else "Mesita member") opens Me › Profile.
- **The Instagram row** shows `@handle` with its mark ([Instagram on the account](instagram.md)), on grey, or a white "Connect Instagram" on Instagram's own gradient (Pato, MESITA-7393); it opens Me › Instagram.

The card never shows the Plan, a follower count or the phone. If the profile read fails, Me shows the error with Retry, never guessed facts.

## The nine cells

`ME_TILES`, three by three (MESITA-7145): Profile · Instagram · Liked, Reservations · Tickets · Notifications, Business · Feedback · Settings. Plan is not a tile ([Plan](plan.md)); Phone is neither a tile nor a Profile row: it is a way to sign in (MESITA-7216).

| Cell | Opens |
| --- | --- |
| Profile | `/me/profile`, [Me › Profile](profile.md) |
| Instagram | `/me/instagram` |
| Liked | `/me/saved`, the places the guest liked |
| Notifications | `/me/notifications`, [Notifications](../notifications/README.md) |
| Reservations | `/me/reservations`, its own page ([Ticket pages](../tickets/ticket-steps.md#where-the-tickets-live), [The guest's side](../reservations/guest-side.md)) |
| Tickets | `/tickets`, [Tickets](../tickets/README.md) |
| Business | `business.mesita.ai` in the in-app browser, Mesita Business's own page: its sign-in, then the guest's places. Never mesita.ai, the guest web, inside the app (Pato, MESITA-8073) |
| Feedback | `/me/feedback`: a field and Send; it lands on Admin › Reports ([Reports](../admins/reports.md)) |
| Settings | `/me/settings` |

Each cell is an icon over an English label (labels stay English in every language). Signals have one design everywhere (Pato, 2026-12-17, MESITA-7256): a **red count** (`components/count-bubble.tsx`, "9+" past nine, the bar's own bubble) is news not opened yet, on **Notifications**, **Reservations** and **Tickets** ([how it clears](../notifications/me-notifications.md)); **quiet grey words** under the label say what is there, "2 upcoming" on Reservations and "1 open" on Tickets, never red. A read not yet landed, or failed, leaves the cell plain.

## In Mesita Wallet

The dark header with the wordmark, the same top card, and six cells, two rows of three (`WALLET_TILES`): **Profile · Instagram · Method**, then **Notifications · Reservations · Settings**. Method opens Payment methods and is hidden with Payments off. There is no Liked, Tickets, Business, Feedback or Referrals: a ticket opens from its notice and from its place's card. Settings has no Share Mesita and names the app Mesita Wallet.

## The Referrals card

**Hidden today:** Referrals is not in the MVP (`REFERRALS_OPEN`, [Referrals](../referrals/README.md)). Open, it looks like this.

Under the cells, in a white box with a hairline and a wine arrow: "Referrals" small, "Earn 50%" big, a line about bringing restaurants with your code, and a round arrow. It opens `/me/partners`, the referral program (internally "partners"; [Me › Referrals](../referrals/me-referrals.md)).

Payment methods (`/pay/methods`) is not on Me: it opens from the Method chip on Pay and from Buy's Change.

## The pages the cells open

They share one look: a white page, with a grey Button kind for quiet actions.

Instagram and Phone share one shape: a centred hero (the icon in a grey circle, the title large, a line under it), then one card of rows.

- **Instagram** (`instagram-screen.tsx`, Pato, MESITA-7390): a card in Instagram's own gradient, blue and purple to pink with orange in the bottom right corner (`instagram-wash.tsx`), with the white Instagram logo, a white tag for the state, the mark's own words ([The mark](instagram.md)), "Your Instagram" and `@handle` big. Under it one card of rows: **Change handle** (the edit form), **Use my Instagram photo** (asks first, the photo's state under its words; hidden for a guest whose privacy is locked, a minor or no year) and **Remove Instagram** in red (asks first). Then **Why Instagram?** (Pato, MESITA-7402): so people on Social know who you are; a Public profile shows the handle and opens the Instagram, a Private one does not. While verifying is off, a quiet grey line: "Verification is coming soon." While it is live, Verify follows. With no handle the page says the same why and asks for one (the @ is fixed).
- **Phone** (`phone-screen.tsx`): the hero is the phone icon, the number or "No phone yet", a Verified or Not verified pill, and "Optional. Only you and Mesita see it." No number: an Add phone button. A number: one card of rows, **Verify** (until verified), **Change** and **Remove**.
- **Notifications** (`features/notifications/screens/notices-screen.tsx`): rows edge to edge with a photo, the sentence with its age, and a View button; "Allow notifications" sits above them while the phone can still ask.
- **Reservations** (`reservations-screen.tsx`): four tabs, Upcoming · Past · Calendar · Limits, opening on Upcoming ([The guest's side](../reservations/guest-side.md)); with no table ahead it says so.
- **Tickets** (`tickets-screen.tsx`): a round Back and the title, then pill filters, Vouchers · Bids · Bills · Gifts · Refunds (Bids only while the `bids` flag is on; Vouchers opens first), and one white card of rows under Now and Earlier, Load more at the end.
- **Settings** (`settings-screen.tsx`): small labels outside the cards, each card only rows. **Account**: the phone, or how the guest signs in when there is no phone (Google or Email, with the address); Language while `guest_language` is on; Subscriptions, only while the guest pays Premier for a place; Calendar, which opens Integrations (the guest's calendars). **Help**: FAQs (a tap opens the questions in place, a tap on one its answer), Contact, Share Mesita. **Legal**: Terms of use, Privacy policy. Then Sign out, which asks first, and a quiet Delete account that opens its own page ([Closing an account](closing-an-account.md)).
