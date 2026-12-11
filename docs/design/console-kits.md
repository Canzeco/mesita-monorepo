# F5. The kits — what every page inherits

Each console has one shared kit, and every page inherits the brand from it. A page never edits a kit file (§F3); a kit change is its own issue.

## Mesita Business — the shell, side menu and Monitor frame

Files: `components/shell/**`, `components/ui/**` and the Monitor frame (`components/place-manage/Monitor*.tsx`, `RowModal.tsx`).

- **Colours come only from brand tokens:** no hex, oklch or raw palette colour in those files. `globals.css` names the roles as utilities: `bg-action-business` / `text-action-business-foreground`, `bg-status-&lt;colour&gt;` / `text-status-&lt;colour&gt;-foreground`, `bg-action-buy-credits`.
- **The near-black means the owner's main action:** the kit's primary `Button`, the ON `Switch`, the picked `ChoicePill`, `ConfirmDialog`'s confirm, Show all on a filtered Monitor list. Danger is `--destructive`, never the Reserve red.
- **Chips:** `StatusBox` is a status in its ticket catalog colour (with a dot while a state runs: On, Visible); `TagBox` is a role, a count, Coming or You. No page draws its own.
- **Type:** titles take the brand display tracking (`--type-tracking-display`); the menu's word "Mesita" reads `--font-wordmark` and `--type-tracking-wordmark`.
- **The side menu** is its own near-black, `#141414`, for everyone, set once in `.business-rail` in `globals.css` (the phone's menu). Its one colour is the Mesita app tile's brand pink; the open page is a white-15% pill. It is 288 px at every width. Below `lg` a sticky top header (`lg:hidden`, `z-30`) holds the menu button, which slides the menu in from the left as a `w-72` drawer at `z-50` over a `z-40` scrim; a row, the scrim, Esc or the button closes it (`BusinessShell.tsx`), so nothing scrolls sideways at 375 px.
- **States:** a Monitor list with no rows is one glyph and one line, centred (`MonitorEmpty`). A failed read is the shell's `LoadFailed`: a destructive card with the page's own sentence ("X didn't load." / "X no cargó." / "X não carregou.", the page name in English in every language, per `failureLines` in `assets/i18n/glossary.json`), the server's words and one Try again that repeats the same read; a failure under an open modal or a draft passes `onRetry`, so Try again repeats the read in place. `MonitorError` draws `LoadFailed` for a failure and a quiet card for the owner-only refusal, which is not an error. Loading is `MonitorLoading` or `PlacePageLoading`, every bone the kit's `BONE_CLASS`; a page whose capability is off is `CapabilityOff`.
- **Controls:** Export, Older, the modal's Close and its links are 44 px touch targets with the kit focus ring. A secondary action is the shell's 44 px quiet pill, `QUIET_PILL_CLASS` (Sign out, All products, Try again). The row modal is a bottom sheet on a phone, clear of the home indicator.
- **Money:** every amount reads MX$ or US$ through `moneyLabel`. A voucher's money bar is the place's part in status green, Mesita's in brand pink and the bonus in Buy Credits green.

## Admin — the kit and rail

Files: `components/admin-ui/**`, `Sidebar.tsx`, `AppShell.tsx`; the map is §C.

- Colours come only from brand tokens (no hex or oklch in the kit).
- Chip tones are the brand status colours, and `StatusChip` is the brand status box (`xs`, the catalog word's own case; Unknown is the grey box in title case).
- Titles take the brand display tracking.
- Every kit button is a 44 × 44 px touch target.
- The rail opens, closes and navigates at 375 px with no sideways scroll.
- Every band is `PageHeader` or `ConfigPageLayout` with a one-sentence line; every list that can be empty has an `EmptyState`; every `Notice` wears its real tone (a note is info, a stop is warning, a done line is success); every amount reads MX$ or US$ with its currency.
