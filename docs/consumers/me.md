# Me

Me is the phone app's last tab, where a guest sees and runs their own account. Signed out, the tab is labelled Sign and opens sign-in. Signed in it shows, top to bottom: the ink identity card, a grid of eight cells, and one wide card, Referrals. The screen is `apps/mobile/src/features/settings/screens/me-screen.tsx`; its routes are under `apps/mobile/src/app/(tabs)/me/`.

## The top card

Photo on the left, name and Instagram line beside it, on Mesita wine (black until MESITA-6968: "black is not the color of Mesita"). Each is its own tap target:

- **The photo** opens the phone's photo picker and uploads at once ([The account](the-account.md#the-photo)). The picked photo shows immediately; a failed upload puts the old one back. No photo shows the name's initial; a small camera badge sits on it.
- **The name** (the first name, else the full name, else "Mesita member") opens Me › Profile.
- **The Instagram line** shows `@handle` with its mark ([Instagram on the account](instagram.md)), or "Connect Instagram"; it opens Me › Instagram.

The card never shows the Plan, a follower count or the phone. If the profile read fails, Me shows the error with Retry, never guessed facts.

## The eight cells

`ME_TILES`, in Pato's pairs (MESITA-6959): Profile · Instagram, Liked · Notifications, Reservations · Tickets, Business · Settings (Notifications and Reservations swapped, MESITA-6963). Plan left with Mesita One ([Plan](plan.md)); Phone is a row inside Profile.

| Cell | Opens |
| --- | --- |
| Profile | `/me/profile`, [Me › Profile](profile.md); its Phone row opens `/me/phone`, [The phone number](../sign-in/phone-number.md) |
| Instagram | `/me/instagram` |
| Liked | `/me/saved`, the places the guest liked |
| Notifications | `/me/notifications`, [Notifications](../notifications/README.md) |
| Reservations | `/me/reservations`, its own page ([Ticket pages](../tickets/ticket-steps.md#where-the-tickets-live), [The guest's side](../reservations/guest-side.md)) |
| Tickets | `/me/tickets`, [Tickets](../tickets/README.md) |
| Business | `/business`, [the app's own Business side](../mobile-app/business-side.md) |
| Settings | `/me/settings` |

Each cell is an icon chip and an English label (labels stay English in every language). Only two carry a badge: **Notifications** its unseen count, **Tickets** its open bills. A read not yet landed, or failed, leaves the cell plain.

## The Referrals card

Under the cells, in a white box with a hairline, the top card's size, with a wine arrow (MESITA-6968): "Referrals" small, "Earn 50%" big, a line about bringing restaurants with your code, and a round arrow. It opens `/me/partners`, the referral program (internally "partners"; [Me › Referrals](../referrals/me-referrals.md)).

The saved card (`/me/card`) is not on Me: it opens from Pay's method card and from Buy's Change.

## The pages the cells open

They share one look: a white page, with a grey Button kind for quiet actions.

Instagram and Phone share one shape (MESITA-6959): a centred hero (the icon in a grey circle, the title large, a line under it), then one card of rows.

- **Instagram** (`instagram-screen.tsx`, design 1 of Pato's six, MESITA-6966): a wine card (MESITA-6968) with the Instagram mark in a soft square, "Your Instagram", `@handle` big and a pill (Verified, or Not verified yet). Under it one card of rows: **Change handle** (the edit form), **Use my Instagram photo** (asks first; hidden for a guest whose privacy is locked, a minor or no year) and **Remove Instagram** in red (asks first), with the photo's state line under it. While verifying is off, a grey note: "Verification is coming soon. Your handle is saved and shows on your public profile." While it is live, Verify follows. With no handle the page asks for one (the @ is fixed).
- **Phone** (`phone-screen.tsx`): the hero is the phone icon, the number or "No phone yet", a Verified or Not verified pill, and "Optional. Only you and Mesita see it." No number: an Add phone button. A number: one card of rows, **Verify** (until verified), **Change** and **Remove**.
- **Notifications** (`features/notifications/screens/notices-screen.tsx`): rows edge to edge with a photo, the sentence with its age, and a View button; "Allow notifications" sits above them while the phone can still ask.
- **Reservations** (`reservations-screen.tsx`): the guest's tables in Tickets' rows, under Now and Earlier; empty, Find a place (MESITA-6959).
- **Tickets** (`tickets-screen.tsx`): a round Back and the title, then pill filters, Vouchers · Bids · Visits · Gifts (Bids only while the `bids` flag is on; Vouchers opens first), and one white card of rows under Now and Earlier, Load more at the end.
- **Settings** (`settings-screen.tsx`): small labels outside the cards, each card only rows (MESITA-6959). **Account**: the phone, or how the guest signs in when there is no phone (Google or Email, with the address); Language while `guest_language` is on; Refunds; Subscriptions, only while the guest pays Premier for a place (MESITA-6959); Calendar, which opens Integrations (the guest's calendars, and MCP marked Soon). **Help**: FAQs (a tap opens the questions in place, a tap on one its answer), Contact, Share Mesita. **Legal**: Terms of use, Privacy policy. Then Sign out, which asks first, and a quiet Delete account that opens its own page ([Closing an account](closing-an-account.md)).
