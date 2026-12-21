# The console kits

Each console has one shared kit, and every page inherits the brand from it: the frame, the menu, the cards, buttons, chips, states and colours. A page never edits a kit file; a kit change is its own issue, because every page changes with it ([the page rules](console-page-rules.md)). Admin's kit is detailed in its [design map](design-map-web-admin.md); this page sets the two side by side and covers Mesita Business, which has no separate map.

## Mesita Business

**Files:** `apps/web-business/src/components/shell/**` (the frame, `BusinessShell.tsx`, `AppBar.tsx`, `Page.tsx`, `place-tab-meta.ts`), `components/ui/**` (`config.tsx`, `manage.tsx`) and the Monitor frame (`components/place-manage/Monitor*.tsx` and `RowModal.tsx`). Business wears the console voice of Admin's map: light and dense, in the design system's sans and colours, with `ink` where Admin has pink ([the theme law](../brand/theme-law.md), MESITA-7529).

**Colours come only from brand tokens:** no hex, oklch or raw palette colour in the kit, except the app bar's blue (below). `globals.css` names the roles as utilities: `bg-action-business` and `text-action-business-foreground`, `bg-status-<colour>` and `text-status-<colour>-foreground`, `bg-action-buy-credits`.

**The owner's main action is the system's dark** (`ink`, the web console's value for the `business` [action colour](../brand/colour.md#action-colours); wine `#940543` until MESITA-7529), like the header band of every page: the kit's primary `Button`, the ON `Switch`, `ConfirmDialog`'s confirm, Show all on a filtered Monitor list. Danger is `--destructive`, never Reserve red.

**Chips:** `StatusBox` is a ticket status in its catalog colour, with a dot while a state runs (On, Visible). `TagBox` is a role, a count, Coming or You. Both live in `components/place-manage/VoucherBadge.tsx`. No page draws its own.

**Type:** titles take the brand display tracking (`--type-tracking-display`). The menu's "Mesita" reads `--font-wordmark` and `--type-tracking-wordmark`. The sign-in page (`components/auth/SignIn.tsx`) sets its one headline, "Mesita Business", in Outfit bold, loaded by `src/app/page.tsx`.

### The frame

`components/shell/BusinessShell.tsx`:

- **The side menu** is dark, the design system's ink, for everyone (MESITA-7500). `.business-rail` in `globals.css` swaps only the tokens the menu draws with; the open page is bold on a row one step lighter. It is 280px (`w-70`) at every width.
- **What it holds,** top to bottom: the word "Mesita", linking Places; two boxes (`Selectors.tsx`), never a dropdown: on top the place in use, one row, which opens Places (MESITA-7554: no organization row), and at the foot your account, one row. **One size for everything** (Pato, 2026-12-20, MESITA-7548: "standarzie sizes in the sidebar menu. its super important"): every row, in a box or not, is 44px tall with 15px words; every mark (place photo, you) is 24px and sits in the icons' 20px column; both boxes have one 16px corner, one border and one 14px caret; the pages, one flat list with no title. Only the pages scroll. What each row does, and the dots and the Activate pill, are in [The console](../business-app/overview.md). The labels come from `PLACE_TAB_META` and `ACTIVITY_META` in `components/shell/place-tab-meta.ts`.
- **A module** (`Module` in `SettingsRows.tsx`, MESITA-7548) is the Places page's box: a title, its count and one button in a 68px top line, what the button opened, then a table whose column heads are the eyebrow type on a grey band. Its columns have fixed widths (`COL_MID`, `COL_STATE`, `COL_ACTS`); on a phone the heads go and a row wraps to two lines.
- **From `lg`** the menu is a fixed rail and the page sits beside it. **Below `lg`** a sticky top header (`lg:hidden`, `z-30`) holds the menu button, the open page's name and the place's photo; the button slides the same menu in from the left as a drawer at `z-50` over a `z-40` scrim. A row, the scrim, Escape or any navigation closes it; while it is open the page behind is `inert`. Nothing scrolls sideways at 375px. Profile's sections draw as one row of pills (`PerformanceTabs.tsx`), one select on a phone; the period picker uses the same select.
- **The app bar** (`AppBar.tsx`; hidden until the [Business phone app](../mobile-app/business-app-later.md), back in the MVP and catching up, opens to places) is a thin blue strip (`#2563eb`) on top of the page column on every page, signed in or out, with a short line and a white "Get the app" pill to mesita.ai/business-portal, the Mesita Business listing. In the console it stays at the top while the page scrolls under it (Pato: "must not be scrollable"), the phone's top bar with it; it never covers the menu.

### States and controls

- **Empty:** a Monitor list with no rows is one glyph and one line, centred (`MonitorEmpty`).
- **Failed read:** the shell's `LoadFailed` (`components/shell/Page.tsx`): a destructive card with the page's sentence ("X didn't load." / "X no cargó.", the page named in English in every language, per `failureLines` in `assets/i18n/glossary.json`), the server's words, and one Try again that repeats the same read. A failure under an open modal or a draft passes `onRetry`, so Try again repeats the read in place. `MonitorError` draws `LoadFailed` for a failure and a quiet card for the owner-only refusal, which is not an error.
- **Loading:** `MonitorLoading` or `PlacePageLoading`, every bone the kit's `BONE_CLASS`.
- **Off:** a page whose capability is off draws `CapabilityOff`.
- **Controls:** Export, Older, the modal's Close and its links are 44px touch targets with the kit focus ring. A secondary action is the shell's 44px quiet pill, `QUIET_PILL_CLASS` (Sign out, Try again). The row modal is a bottom sheet on a phone, clear of the home indicator.
- **Money:** every amount reads MX$ or US$ through `moneyLabel`. A voucher's money bar shows the place's part in status green, Mesita's in brand pink, and the bonus in Buy Credits green.

## Admin

**Files:** `apps/web-admin/src/components/admin-ui/**`, `components/Sidebar.tsx`, `components/AppShell.tsx`. The full kit, templates and lint guard are the [web-admin design map](design-map-web-admin.md).

- The kit draws only with the [design system](design-system.md)'s `ds-` utilities (MESITA-7627): no hex, no oklch, no brand or role colour in a kit file.
- Chip tones are the system's status tones, at the Badge's size; `StatusChip` is the system's StatusBox (12px, the catalog word's own case; Unknown is the grey box in title case).
- Titles are the system's sans in its type styles.
- Every kit button is a 44 × 44px touch target.
- The rail is the design system's ink in both consoles (MESITA-7500); in Admin its links are the system's WebNav capsules. It opens, closes and navigates at 375px with no sideways scroll.
- Every page band has a one-sentence line (in Admin every page is `ConfigPageLayout`); every list that can be empty has an `EmptyState`; every `Notice` wears its real tone (a note is info, a stop is warning, a done line is success); every amount reads MX$ or US$.
