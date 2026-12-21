# Design map: web-admin (§C)

How Admin (`apps/web-admin`, admin.mesita.ai) builds its pages: one light skin, one kit, two page templates, five type roles, and a lint guard that fails any page drawing its own chrome. The kit and shell (MESITA-7627) and every page (MESITA-7631) wear the [design system](design-system.md): every class names a `ds-` token; the specs are the system's. Code comments and lint messages cite this page as "Design §C". Token values live in `src/app/globals.css` and the fonts in `src/app/layout.tsx`; this map says when to use what. Package law is `apps/web-admin/CLAUDE.md`.

## The voice

Calm and light: white cards on the system's grey page. Only the rail inverts, in `ink`; the sign-in page stays light. Pink is the one accent (the main button with dark words, a switch that is on, a card's icon chip, the rail's current link, the focus ring), never a canvas.

**One skin, one kit:** every page imports its chrome from the barrel `@/components/admin-ui` and nowhere deeper. Kit files import each other directly.

## The two templates

Every page under `src/app/(app)/` is one template, `ConfigPageLayout` (MESITA-7352): the white band (title, one line, at most one thing in `right`, no eyebrow), an optional `subnav` row directly under it, then one full-width column of `SectionCard`s at one gap (`gap-6`). The kit does not export the container or the band, so a page cannot build its own chrome, width limit or card gap.

1. **A page that saves** passes `save` to the template and registers each part with `usePageSave(name, part)`: one sticky bar at the foot, one dialog for what is dangerous ([how it behaves](../admins/configurations.md#how-every-configuration-page-works)). No card has a Save.
2. **A page that lists** puts search and filters in the card's top row and the `Table` inside the card. Wide `Table`s are allowed.

Rules for both: page actions live only in the band's `right` slot (it wraps under the title below `sm`); card actions only in a card's `right` slot or its footer. A page's sections or tabs are one row of pills in `subnav`, a `JUMP_BAR_CLASS` nav (Discovery's `JumpRow`; tabs are `PageTabs`), never a row inside the body. Page chrome is built in `page.tsx` or `layout.tsx`, never in a client file. A title never says "Config". The canonical new config page is the template plus a `Notice`.

A config skeleton:

```tsx
import { ConfigPageLayout, SectionCard } from "@/components/admin-ui";

<ConfigPageLayout save title="Models" description="…">
  <SectionCard icon={<Cpu />} title="…" right={<Chip>…</Chip>}>
    …
  </SectionCard>
</ConfigPageLayout>
```

**Special pages:**

- **Multiple Places** is three cards: Google Search, Mesita Search and Actions, whose bar sticks to the foot of the screen (`MultiplePlacesClient`, `ActionBar`).
- **Admins, Consumers, Managers, Places and Commerces** are one component, `components/ObjectTable.tsx`: a search over one table. A page passes rows and columns and draws nothing itself (MESITA-7416). A place's name is `PlaceName`, which opens Mesita Business's Admin tab; Admin has no place screen of its own.
- **Sign-in and the access gate** are a centred `bg-hero` with an `OVERLAY_SURFACE_CLASS` card; the title is `title-2`, bold, in the sans.

**Loading and crashes:** the shared `(app)/loading.tsx` draws `<PageSkeleton />` (a band and card bones). Table pages (Logs, Consumers, Managers, Places, Reservations) add their own `loading.tsx` with the table variant; card pages (Commerce, Payments at `/payments`) the cards variant; Models draws its own two-card skeleton. A crash is the shared `(app)/error.tsx` with `PageErrorState`, whose Try again is a full reload.

## The one skin

The base library is shadcn/ui, its primitives kept in `admin-ui/ui/` as kit internals and edited to the skin.

- **The card** is the system's SectionCard: no border, no shadow; its right slot stacks under the title below `sm`. `tone="danger"` keeps it white, turns its icon chip `status-red` and adds the Danger tag (the database reset).
- **Only overlays float:** `OVERLAY_SURFACE_CLASS` (the system's Window) for popovers, map overlays and `ConfirmDialog`; `DRAWER_SURFACE_CLASS` for the phone drawer.
- **Shapes:** the system's corners; inner wells are `INSET_CLASS` (hairline, no fill).

## The kit

`apps/web-admin/src/components/admin-ui/`, exported from `index.ts`:

- **layout:** `ConfigPageLayout`, the one page template. `PageContainer` and `PageHeader` stay inside the kit (the template and the loading screen use them).
- **card:** `SectionCard`, `CardGroup`, `Stat` (the only source of stat numerals, a StatGrid cell). Every card has an icon, and its content starts 16px under the header: the kit sets that distance, never the page. `readOnly` adds the Read-only tag (values the console shows and cannot change); `tone="danger"` adds the Danger tag. A card never sits inside another. `CardGroup` is the only heading outside a card: the group header, an optional line, then its cards (`columns={2}` for small siblings: Ping's vendors, Database's jobs).
- **button:** `Button`, the system's Button. Tones `primary`, `tinted`, `secondary` (grey), `ghost` (plain), `danger` (danger words on grey: no red button) and `danger-ghost`; sizes `md` (50), `sm` (30), `field` (48, flush with a field), `icon` (30). `type` defaults to `button`; a submit says `type="submit"`. `href` renders a link; an absolute http(s) link opens a new tab; a disabled or pending link is an `aria-disabled` span with `role="link"`. `pending` shows a spinner and disables it.
- **field:** `TextField`, `SearchField`, `TextAreaField`, `SelectField` (native), `NumberField`, `NumberCell`, `TextAreaCell` (a text box as a table cell, as tall as its text), `ReadField`; a labelled field sits in the internal `FieldWell` (label row, control, hint). The box and label are the system's Field. A `NumberField` is named by its label alone, with range and hint as its description. In it, a comma grouping thousands ("1,000") is a separator, any other comma is a decimal comma, and a first group starting with 0 ("0,500") is always decimal.
- **region:** `RegionField`, an optional country picker: a combobox filter whose highlighted option a screen reader announces, closing on a click outside or blur.
- **file:** `FileField`, one file picker; a read error shows as a `Notice`.
- **chip:** `Chip`, the system's Badge, with tones `neutral`, `success` (done, live, on), `warning` (attention, pending, fallback), `danger` (failed, blocked). Categories are neutral and told apart by text; the dot marks only something live or running. `StatusChip` is the system's StatusBox in the catalog's colour and word; Unknown is the grey box.
- **notice:** `Notice` with tones `error` (`role="alert"`), `warning`, `info` (grey) and `success`, in the system's status tones. Not dismissible. A note is info, a stop is warning, a done line is success.
- **table:** `Table`, `THead`, `TBody`, `Tr`, `Th`, `Td`, the system's DataTable. It scrolls inside its card; numbers are right-aligned and tabular; the identity column can be `sticky`.
- **states:** `Spinner`, `Skeleton` (`cards` or `table`, each a `role="status"` region with a hidden label; still bones, never pulsing), `PageSkeleton`, `EmptyState` (centred), `PageErrorState` (the system's error state, a `tinted` Try again).
- **dialog:** `ConfirmDialog` for one act, `ReviewDialog` for a row's facts with several decisions. Radix loads on first open; focus starts on Cancel; pending disables Cancel and Escape; a failure stays open with a `Notice` and moves focus to Confirm.
- **FAQs:** the last card. **save:** `usePageSave` (a part under the page's one `SaveBar`; the run is `save-run.ts`).
- **controls:** `Switch` (the system's), `SwitchRow` (a SettingsGroup row in a hairline box), `Checkbox` (picks a row of a list, 44px hit area), `ChoicePill` (the system's Chip), `Collapsible` (native `details`, a ChevronRight turned 90°; a URL hash naming its id opens it, a malformed hash is ignored), `CopyIdButton` (says Copied, or Couldn't copy).
- **use-config-editor:** `useConfigEditor`. A good server seed is the config, with no second fetch; only a failed seed re-fetches on mount, and Save waits for it.
- **classes:** the only class strings: `FOCUS_RING_CLASS`, `FOCUS_RING_ON_DARK_CLASS`, `TOUCH_TARGET_CLASS`, the overlay and drawer surfaces, the sticky column classes, and `JUMP_CHIP_CLASS` for jump rows (imported from `admin-ui/classes`). Jump chips and `PageTabs` are Chips: Admin's rows run past a SegmentedControl's four.

**Escape hatches:** `className` is for layout only (margin, width, grid), merged with plain `clsx`. There is no tailwind-merge, which would cost every route about 7 KB. Refs forward and native props spread.

**Focus and touch:** every control has the kit focus ring (`FOCUS_RING_CLASS`, a 2px `ring` offset 2px, so a pink ring on a pink capsule reads as a ring) and a 44px hit area (`TOUCH_TARGET_CLASS`, paint untouched). Fields show focus as the system's `tint-text` edge. Keep `outline-hidden`, not `outline-none`: in Tailwind v4 only `outline-hidden` keeps a transparent outline under Windows forced colours, where box-shadow rings do not paint.

## The rail and shell

`components/AppShell.tsx` and `components/Sidebar.tsx`:

- From `lg` the rail is a fixed `w-60` column. Below `lg` it is a drawer opened from a sticky top bar; the closed drawer is `inert`, and while it is open the page behind it is `inert`. Escape closes it.
- The rail is `ink` with the system's WebNav links: rows 40px (44px in the drawer), Phosphor icons, the open row a `pink-950` capsule with `pink-200` words and a filled icon. Group labels are dimmed, sentence case: Objects, Settings, Revisions, Activity, Analysis, with Account on top. Only the groups scroll, with a thin scrollbar at the left.
- On top, "Mesita" in Outfit 700 and a dimmed "Admin" (`AdminWordmark`); the word inherits its colour, so it also sits on the light phone top bar. Focus rings on the rail use `FOCUS_RING_ON_DARK_CLASS`.
- Below `lg` the top bar is the system's NavBar; the drawer's scrim is `dim`.
- Other shared piece: `GoogleSignInButton`.

## Type: five roles

1. Page title: the band's `h1`, `title-1`.
2. Card title: `SectionCard`'s `headline`, one size on every card.
3. Group label: `eyebrow`, drawn by `CardGroup` above cards.
4. Body and help: `subhead`; subtitles and hints `footnote`, muted.
5. Meta: `footnote` or `caption-1`.

Every `h1`–`h3`, in the kit and in pages, sets `font-sans` over the global display face; only `/brand`'s type specimens show the display face, as the brand's samples.

Pages draw with the system's text roles (`text-ds-*`), never Tailwind's `text-sm`/`text-lg` or the `type-*` utilities: dense meta is `caption-2` (11px, the floor), a group label `eyebrow` uppercase. The `type-*` utilities stay generated from `src/lib/type-roles.ts` ([Type](../brand/type-and-voice.md)) and no page uses them. One lead per page: a `Stat` row where a count already shows (Ping), otherwise the most-used card. At most one `primary` button per card.

## Tokens

The kit's tones and the pages name the system's tokens directly (`text-ds-muted`, `border-ds-separator`, `text-ds-status-green-ink`); info has no hue. No page uses the theme roles (`text-muted-foreground`, `border-border`) or the `--success`/`--warning` aliases any more. Page spacing is the system's steps (`gap-ds-md`, `p-ds-xl`): a Tailwind half step (6, 10, 14px) is not used; corners are `rounded-ds-*`. Kit titles take their `text-ds-*` letter-spacing, not `--type-tracking-display`. `--paper` is declared at the root; `--page` exists only inside `.member-phone`.

**Utilities:** `bg-hero`, `bg-brand` and `bg-pink-gradient` (sign-in, gate and `/brand` only), `scrollbar-none`, `pb-safe`. `shadow-elev` is still declared and nothing uses it: floating is `shadow-ds-float`.

## States

- Clean: Save disabled. Dirty: enabled. Pending: controls disabled, Save loading.
- **Load error: Save stays disabled.** A part whose settings did not load is never written (`admin-ui/save-run.test.ts`).
- An error is `Notice tone="error"`. An empty list is `EmptyState`.
- A destructive act goes through `ConfirmDialog`. The database reset is `SectionCard tone="danger"` with `Button tone="danger"`.

## On a phone

Inputs render at 16px below `sm`, or iOS Safari zooms the page and never zooms back. Long machine strings (URLs, Google Place IDs) break inside their cell (`overflow-wrap: break-word`) instead of widening the card. The rail opens, closes and navigates at 375px with no sideways scroll.

## The lint guard

`pnpm lint` runs ESLint `no-restricted-syntax` (`apps/web-admin/eslint.config.mjs`) on `src/**` outside `admin-ui/`. It fails, with a `[kit/…]` message naming the replacement: a raw palette colour, an arbitrary colour value, `bg-white`, `text-white` or `bg-black`, any `shadow-`, `bg-pink-gradient`, `bg-brand` or `bg-hero`, a single-literal `rounded-2xl` plus `border` card, a raw `<button>`, `<input>`, `<select>` or `<textarea>`, or an import from `admin-ui/ui/*`. Sign-in, the access gate and `/brand` may keep the brand backgrounds, white text on them and their one shadow (through `OVERLAY_SURFACE_CLASS`).

No exceptions: every file passes, and the one inline disable of the rule is the Google sign-in button (`components/auth/GoogleSignInButton.tsx`, Google's brand rules), named on its line. Lint does not see radius steps, card padding, card-title size, class strings split across `cn()` literals, inline `style={{ color }}` or a `div role="button"`; the kit and PR review hold those.

## Don't

Dark page content · a rose wash on the canvas · a card shadow · a red button · a page-local card, button, chip, input, banner, eyebrow, switch row or skeleton · an import from `admin-ui/ui/*` · an ESLint ignore or a second inline disable · a hand-rolled focus ring or a bare `outline-none`.
