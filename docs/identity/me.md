# B. Me

Me is the phone app's last tab (`features/settings/screens/me-screen.tsx`). Signed out, the tab is Sign. Signed in it shows the ink card, eight cells, then two cards: Referrals and Mesita Business.

## The ink card

**Photo left, name and handle beside it, on black** (MESITA-6332). Three doors, each its own target:

- **The photo** opens the native picker and uploads at once (MESITA-5382); the picked photo shows at once and a failure puts the old one back. No photo shows the name's initial. A small camera badge sits on it.
- **The name** (the first name, else the full name, else "Mesita member") opens Me › Profile, with a chevron.
- **The Instagram line** shows "@handle" with its mark (a white ✓ for Verified, the grey ? for Not verified, [Instagram on the account](instagram.md)), or "Connect Instagram"; it opens Me › Instagram.

The card carries no Plan, no follower count and never the phone. A failed profile read shows the error with Retry, never guessed facts.

## The eight cells

`ME_TILES`, in pairs (MESITA-6331; Referrals left the grid for its card, MESITA-6520):

- Profile · Plan
- Instagram · Phone
- Notifications · Tickets
- Liked · Settings

Each cell is an icon chip and a label; no cell prints a guest fact. **Notifications** shows its unseen count and **Tickets** its open bills; no other cell carries a badge, and a read not landed yet, or failed, leaves the cell plain.

| Cell | Opens |
| --- | --- |
| Profile | `/me/profile`, [Me › Profile](profile.md) |
| Plan | `/me/plan`, below |
| Instagram | `/me/instagram`, below |
| Phone | `/me/phone`, below |
| Notifications | `/me/notifications`, below |
| Tickets | `/me/tickets`, below |
| Liked | `/me/saved`, the places the guest liked |
| Settings | `/me/settings`: Integrations, Account, Help, FAQs, Legal, then Sign out; Delete account opens its own page, which asks first |

## The two cards

Under the grid, full width, panel corners (MESITA-6520, Pato: "both referrals and business app must be better boxes"; option B of the design):

- **Referrals**, on Mesita pink-600: "Referrals" small, "Earn 50%" big, "Bring restaurants to Mesita with your code.", and a white round arrow. It opens `/me/partners`, the referral program (internally "partners").
- **Mesita Business**, on the ink: a shop icon tile, "Mesita Business", "Switch to your place", and the two-arrow swap mark, the mirror of the Business side's Switch to Mesita (MESITA-6330). It opens the app's own Business side (`/business`) over the tabs. It replaced the quiet grey Switch to Business button (MESITA-6340).

**Not on Me:** the saved card (`/me/card`) opens from Pay's method card and from Buy's "Change"; there is no Welcome cell and no Method cell.

## The pages the cells open

**Five pages wear the web's last look** (MESITA-6345): the phone draws them from the deleted web app's last code (`f89818baa^`), on a white page. A `grey` Button kind (the web's bg-muted) carries their quiet actions.

- **Plan** (`plan-screen.tsx`): this month's card ("{used} of {cap} reservations used", a red "Limit reached" pill at the cap, the reset day); Free as one line with a black Current pill; the Mesita One card, its Current pill on the pink band and a white Soon pill on each perk not built yet, with the action the guest's plan calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled), or nothing (an operator's grant, or a payment still processing). Upgrade opens Stripe Checkout and comes back to `/me/plan?plan=<session>`; a pending payment is read again every 4 s, 15 times, then Check again. What the server answers is [What the guest has](what-the-guest-has.md).
- **Instagram** (`instagram-screen.tsx`): a "Your Instagram" panel. One row holds the mark's chip, the handle over its Verified or Not verified line, and an underlined Edit; Verify, or "Verification isn't available yet. Your handle is saved.", sits under it. A "Photo" panel holds one grey "Use my Instagram photo" button. Editing is the same panel with grey Cancel and Remove. The rules are [Instagram on the account](instagram.md).
- **Phone** (`phone-screen.tsx`): one card, "Phone" over the number or "Add". Only a verified number wears a pill (green Verified). Change, Remove and Cancel are grey buttons; the SMS Verify is optional. The number is never shown to other guests. The rules are [Sign-in and onboarding](sign-in-and-onboarding.md).
- **Notifications** (`notices-screen.tsx`): rows edge to edge with a hairline under each, a 44pt photo, the sentence with its age in grey, and a grey View. "Allow notifications" is a grey button above the rows while the phone can still ask; after a no, a line and the phone's Settings. Empty is Liked's empty page (MESITA-6344).
- **Tickets** (`tickets-screen.tsx`): a grey rounded bar of three equal tabs with icons (Visits, Vouchers, Gifts), the chosen one black. Rows run edge to edge with a hairline, no card. Empty is Liked's empty page with the tab's one action (MESITA-6344). Load more is a full-width bordered button.

**History.** The web guest app's Me had a centred identity card of four boxes (name, Instagram, Class, Plan), a Class sheet, a Connector tile and a Welcome checklist; Class went with VIP (MESITA-5446, 2026-12-03), the Welcome cell with MESITA-6331, and the web app with MESITA-6289.
