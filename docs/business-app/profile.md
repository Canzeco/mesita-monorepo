# Profile

Profile (`/places/<id>/profile`) is the place editor: what guests see about the place, edited by its team. The claim's Open the profile lands here. The owner and editors change the place's own fields; Mesita's fields stay Mesita's. Who may edit each field and the profile's data model are [Places](../places/README.md).

## What it shows

One box at a time, picked on the one bar inside the header ([The page header](overview.md#the-page-header)) (MESITA-6781, MESITA-7676): **Basics**, **Photos** (the gallery and the **Profile picture**), **Location**, **Hours**, **Links** and **Reviews**. Every box stays mounted, so moving between them keeps the draft, and an address ending in a box's id (`#basics`, `#photos`, `#location`, `#hours`, `#links`, `#reviews`) opens it. Profile has no read of its own: the place layout's `business-place-get` gates and fills it.

In the code, `PlaceSection.tsx` holds the pills and mounts one `Profile*Card.tsx` per box; the draft and its save are `usePlaceForm.ts`, and the form's model (days, link fields, the patch each box sends) is `profile-form.ts`, all under `components/place-manage/sections/`.

**Preview** is a button in the header that opens the guest place inside a phone frame, drawn by `packages/place-profile`, the same module as the guest place screen; its buttons are drawn but do nothing. Notes on it say what is still being filled in and that unsaved edits are not shown. `/places/<id>/preview` redirects to Profile.

## Saving

One save bar holds **Discard** and **Save changes** for the whole page. The save calls `business-place-update`, which runs the shared `_shared/places/place-update-apply.ts` (the same code the admin and guest doors use). An owner's or editor's save may touch only the place's own fields; a field Mesita sets is refused with `not_owner_field`, never silently dropped. Mesita staff write as the admin console does.

Unsaved edits are guarded: Back asks about them, the tab asks before it closes, and any in-app link that leaves the place opens the discard dialog first (links to the place's other pages pass, since the draft stays loaded). A request that gets no answer shows an error and unlocks the page.

## Basics

Six rows: **Google name**, **Google price** (the `$` level with its name and price band) and **Google category** are Google's and read-only; **Mesita families**, **Mesita presentation** (with a count of its characters against the limit) and **Mesita tags** are the team's to edit. An edited family, presentation or tags list stays the team's through every Enrich; the row then says "Enrich keeps it" beside a **Reset** that hands it back to the next Enrich at once (no Save needed). A save sends only the Basics fields that changed, so an untouched field stays Enrich's.

## Location

Read-only: the **Google address**, the **Google Place ID**, the **Mesita zone** (inferred by Create and every Enrich) and a Google map of the place's point.

## Photos

The place's one gallery (`photos`), cover first, up to Enrich's gallery cap. The team adds photos, drags one onto another's place or uses earlier/later arrows, makes one the cover and removes. Tapping a photo opens it full size on dark, with arrows, the keyboard's arrows and every photo in a row under it (MESITA-7570). A white panel beside it (under it on a phone) says Photo N of M, Cover on the first, and where it came from (Google, Instagram, uploaded here, or Google at creation). Then Enrich's description of it (`photo_analysis`, read by `lib/photo-analysis.ts`): what it shows in one sentence, then a short table of Shows, Quality (dots, of 5), Light, Shape and Enrich (Shows it early, after the best, or last, from VERDICT white, gray or black). An older description with no tags shows as the sentence alone. Make cover and Remove work as on the grid, kept at the page's Save. Staff also read How Enrich picks: Analysis describes each photo, Sorting orders them; the prompts themselves are in Admin › Configurations › Enriching › Images.

An added photo is shrunk in the browser to a 2048 px JPEG and stored at once by `business-place-photo-upload` (JPG, PNG or WEBP, up to Edition's largest photo, 8 MB at most, after [Edition's safety check](../edition/safety-checks.md), under `place-images/business/<place>/`, with its 160, 640 and 1280 sizes). It reaches guests only with the page's Save; Discard drops it, and uploads nothing shows are swept after a day. A save may hold only photos the gallery already shows or this place uploaded (`photo_not_ours` otherwise). A saved gallery sticks: Enrich and Google updates write around it, and the card says so beside a **Reset** that hands the gallery back to the next Enrich. How the gallery works is [Places](../places/README.md).

## Profile picture

The round photo guests see beside the place's name, and the photo on the menu's place capsule. Until the team picks one it follows the cover ("Your cover photo · Changes when the cover changes"). **Change** opens the gallery as round tiles plus an upload tile; a pick reads "Your pick · Stays when the gallery changes" with **Use the cover** to go back. It saves with the page's Save.

## Hours

One row per day, Monday to Sunday, in the place's local time; the box's subtitle names the timezone ("America/Monterrey (CST)"). Each day has an **Open** switch: off reads Closed, and turning a day back on with no times kept fills 09:00 to 21:00. Hours keeps every range of a day; each later shift can be edited or removed, but the page cannot add one. A half-typed time blocks the save instead of closing the day.

## Links and reviews

The **Links** box has one row per link, in this order: Website, Instagram, Facebook, WhatsApp, Google Maps, Uber Eats, OpenTable, Foursquare, then Phone. Each row has an icon by its name (MESITA-7499), the field, a number under it where the link earns one, and Open at the right once it holds a value. The numbers: Google Maps the rating and review count, Instagram and Facebook the followers, Foursquare its popularity score; with no number stored, the line is left out. Google Maps and Foursquare are filled by Mesita and read-only. WhatsApp and Phone take a number with a country picker (WhatsApp is stored as a `wa.me` link). An Uber Eats store link or an OpenTable restaurant link on the service's own domain is named beside Open. Saving a changed Instagram or Facebook link starts a reviews update in the background, at most once per place in ten minutes.

**Reviews** is the last box, read-only, for the whole team. It shows the three newest reviews; **See all reviews** opens a modal with Newest · Highest · Lowest, ten a page. The list is anonymous, as guests read it: `business-place-get` passes `google_reviews` through `_shared/places/anonymous-reviews.ts`, so only stars, comment and date reach Business. `/places/<id>/reviews` redirects to `/profile#reviews`. Syncing reviews is a staff action on [Admin](admin.md).

## Building

A new place is built before anyone sees it ([Create](../creation/create.md)); there is no in-progress tag on the page. How a profile is filled is [Enrichment](../enrichment/README.md).

## Reservations

The last pill, at `#reservations` (it read Settings until MESITA-7538, and `#settings` still opens it; `components/place-manage/sections/ReservationsPanel.tsx`; General's until MESITA-7443). Its rows save on their own tap, not with the form's Save.

- **Table requests**: the word On or Off over one grey line, with a switch. It saves the moment it flips, as the operator's answer, so a later Enrich cannot reopen or close bookings.
- **Booking phone**: the number the Reservationist dials and where it comes from, with **Change** (or **Add** when there is none). The field opens on that tap, holding the number shown, with Save, Cancel and, for a number of the place's own, **Use Google's number**. It is the app's one phone field: a flag and dial code picker beside the number, so no one types a country code (MESITA-7567). The server stores it as E.164. How booking works is [Reservations](../reservations/README.md) and [Voice agent](../voice-agent/README.md).

Nothing here says or changes whether guests see the place (MESITA-7538): a place's team cannot hide its profile. Only Mesita staff read and set it, on [Admin](admin.md).

There is no Notifications card on a place's pages (MESITA-7231, MESITA-7660): notifications belong to the person, like the language. Account has one Notifications row that says they reach the phone; the switches themselves are on the phone app's Account page ([Switches](../notifications/switches.md#a-team-members-own-switches)), because only that app receives the pushes.
