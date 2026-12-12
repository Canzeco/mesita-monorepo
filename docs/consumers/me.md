# Me

Me is the phone app's last tab, where a guest sees and runs their own account. Signed out, the tab is labelled Sign and opens sign-in. Signed in it shows, top to bottom: the ink identity card, a grid of ten cells, and one wide card, Referrals. The screen is `apps/mobile/src/features/settings/screens/me-screen.tsx`; its routes are under `apps/mobile/src/app/(tabs)/me/`.

## The ink card

Photo on the left, name and Instagram line beside it, on black. Each is its own tap target:

- **The photo** opens the phone's photo picker and uploads at once ([The account](the-account.md#the-photo)). The picked photo shows immediately; a failed upload puts the old one back. No photo shows the name's initial; a small camera badge sits on it.
- **The name** (the first name, else the full name, else "Mesita member") opens Me › Profile.
- **The Instagram line** shows `@handle` with its mark ([Instagram on the account](instagram.md)), or "Connect Instagram"; it opens Me › Instagram.

The card never shows the Plan, a follower count or the phone. If the profile read fails, Me shows the error with Retry, never guessed facts.

## The ten cells

`ME_TILES`, in pairs:

| Cell | Opens |
| --- | --- |
| Profile | `/me/profile`, [Me › Profile](profile.md) |
| Plan | `/me/plan`, [Plan](plan.md) |
| Instagram | `/me/instagram` |
| Phone | `/me/phone`, [The phone number](../sign-in/phone-number.md) |
| Notifications | `/me/notifications`, [Notifications](../notifications/README.md) |
| Reservations | `/me/tickets?tab=reservations`, [The guest's side](../reservations/guest-side.md) |
| Liked | `/me/saved`, the places the guest liked |
| Tickets | `/me/tickets`, [Tickets](../tickets/README.md) |
| Business | `/business`, [the app's own Business side](../mobile-app/business-side.md) |
| Settings | `/me/settings` |

Each cell is an icon chip and an English label (labels stay English in every language). Only two carry a badge: **Notifications** its unseen count, **Tickets** its open bills. A read not yet landed, or failed, leaves the cell plain.

## The Referrals card

Under the cells, on the ink card's ground: "Referrals" small, "Earn 50%" big, a line about bringing restaurants with your code, and a round arrow. It opens `/me/partners`, the referral program (internally "partners"; [Me › Referrals](../referrals/me-referrals.md)).

The saved card (`/me/card`) is not on Me: it opens from Pay's method card and from Buy's Change.

## The pages the cells open

They share one look: a white page, with a grey Button kind for quiet actions.

- **Instagram** (`instagram-screen.tsx`): a "Your Instagram" panel. One row holds the mark, the handle over its Verified or Not verified line, and an underlined Edit; under it, Verify while verifying is live, else "Verification isn't available yet. Your handle is saved." Editing shows the field with grey Cancel and Remove (Remove asks first). A "Photo" panel holds one grey "Use my Instagram photo" button, hidden for a guest whose privacy is locked (a minor, or no year). The rules are [Instagram on the account](instagram.md).
- **Phone** (`phone-screen.tsx`): one card, "Phone" over the number, or "Add". Only a verified number wears a pill (green Verified). Verify, Change and Remove are its actions.
- **Notifications** (`features/notifications/screens/notices-screen.tsx`): rows edge to edge with a photo, the sentence with its age, and a View button; "Allow notifications" sits above them while the phone can still ask.
- **Tickets** (`tickets-screen.tsx`): a round Back and the title, then pill filters, All · Vouchers · Bids · Visits · Gifts · Reservations (Bids only while the `bids` flag is on), and one white card of rows under Now and Earlier, Load more at the end.
- **Settings** (`settings-screen.tsx`): Integrations (the guest's calendars, and MCP marked Soon); Account (the phone, or how the guest signs in when there is no phone; Language while `guest_language` is on; Refunds); Help (Contact, Share Mesita); FAQs; Legal (Terms of use, Privacy policy); then Sign out, which asks first, and a quiet Delete account that opens its own page ([Closing an account](closing-an-account.md)).
