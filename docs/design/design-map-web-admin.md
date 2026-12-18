# Design map: web-admin (§C)

How Admin (`apps/web-admin`, admin.mesita.ai) builds its pages: one light skin, one kit, two page templates, five type roles, and a lint guard that fails any page drawing its own chrome. Code comments and lint messages cite this page as "Design §C". Token values live in `src/app/globals.css` and the fonts in `src/app/layout.tsx`; this map says when to use what. Package law is `apps/web-admin/CLAUDE.md`.

## The voice

Calm and dense, light theme. Only the rail inverts: a dark rail in the console's ink (`bg-foreground` with `text-background`); the sign-in page stays light. Pink is an accent, never a canvas: it reaches Admin only through `--ring` (the focus ring) and the sign-in, access-gate and `/brand` pages. Primary buttons are **ink** (`bg-foreground text-background`), never `bg-primary`. `--radius` is 0.875rem (14px).

**One skin, one kit:** every page imports its chrome from the barrel `@/components/admin-ui` and nowhere deeper. Kit files import each other directly.

## The two templates

Every page under `src/app/(app)/` is one template, `ConfigPageLayout` (MESITA-7352): the white band (title, one line, at most one thing in `right`, no eyebrow), an optional `subnav` row directly under it, then one full-width column of `SectionCard`s at one gap (`gap-6`). The kit does not export the container or the band, so a page cannot build its own chrome, width limit or card gap.

1. **A page that saves** keeps each save scope's ink `SaveRow` inside its card; when one save covers many cards, the page uses one sticky `SaveBar` instead (Creation and Updation), and the host keeps `pb-24` so the bar never covers content.
2. **A page that lists** puts search and filters in the card's top row and the `Table` inside the card. Wide `Table`s are allowed.

Rules for both: page actions live only in the band's `right` slot (it wraps under the title below `sm`); card actions only in a card's `right` slot or its footer. A page's sections or tabs are one row of pills in `subnav`, a `JUMP_BAR_CLASS` nav (Discovery's `JumpRow`, Multiple Places' `PipelineNav`, the Logs tabs), never a row inside the body. Page chrome is built in `page.tsx` or `layout.tsx`, never in a client file. A title never says "Config". The canonical new config page is the template plus a `Notice`.

A config skeleton:

```tsx
import { ConfigPageLayout, SectionCard } from "@/components/admin-ui";
import { KnobState, SaveRow } from "@/components/admin-ui/config";

<ConfigPageLayout title="Models" description="…">
  <SectionCard icon={<Cpu />} title="…" right={<KnobState … />}>
    …
    <SaveRow … loadError={loadError} />
  </SectionCard>
</ConfigPageLayout>
```

A list skeleton: `<ConfigPageLayout title="…" description="…"><SectionCard icon={<List />} title="…"><Table>…</Table></SectionCard></ConfigPageLayout>`.

**Special pages:**

- **Multiple Places** is one flat page: five boxes, Google Search, Mesita Search, Mesita Create, Mesita Edit, Mesita Delete (`manage-multiple/pipeline.ts`), under a sticky row of jump chips (`PipelineNav`, the page's `subnav`).
- **Single Place** is a finder. A found place opens in Mesita Business's Admin tab (`businessPlaceHref(placeId, "admin")` in `SinglePlaceClient.tsx`); Admin has no place screen of its own.
- **Sign-in and the access gate** are a centred `bg-hero` with a `bg-card shadow-elev rounded-2xl` card.

**Loading and crashes:** the shared `(app)/loading.tsx` draws `<PageSkeleton />` (a band and card bones). Table pages (Logs, Consumers, Managers, Single Place, Reservations) add their own `loading.tsx` with the table variant; card pages (Credit Lines, Payments at `/payments`) the cards variant; Models draws its own two-card skeleton. A crash is the shared `(app)/error.tsx` with `PageErrorState`, whose Try again is a full reload.

## The one skin

The base library is shadcn/ui, its primitives kept in `admin-ui/ui/` as kit internals and edited to the skin.

- **The card:** `bg-card border-border rounded-2xl border p-4 sm:p-6`, no shadow. Its header is an optional muted icon (never a tinted icon chip), the title, a wrapping `text-sm` muted subtitle, and a right slot that stacks under the title below `sm`. `tone="danger"` is `border-destructive/40 bg-destructive/5` (used by the database reset).
- **Only overlays float:** `OVERLAY_SURFACE_CLASS` (`bg-card border-border rounded-2xl border shadow-elev`) for popovers, map overlays and `ConfirmDialog`; `DRAWER_SURFACE_CLASS` (a shadow) for the phone drawer.
- **Shapes:** buttons and chips `rounded-full`, inputs `rounded-xl`, inner wells `INSET_CLASS` (hairline, `rounded-xl`, `p-4`, no fill).

## The kit

`apps/web-admin/src/components/admin-ui/`, exported from `index.ts`:

- **layout:** `ConfigPageLayout`, the one page template. `PageContainer` and `PageHeader` stay inside the kit (the template and the loading screen use them).
- **card:** `SectionCard`, `CardGroup`, `Stat` (the only source of stat numerals). Every card has an icon, and its content starts 20px under the header: the kit sets that distance, never the page. `readOnly` adds the Read-only tag (values the console shows and cannot change); `tone="danger"` adds the Danger tag. `inset` draws it small, for a titled box inside another card (Google Search results); a full card never sits inside one. `CardGroup` is the only heading outside a card: the group label, an optional line, then its cards (`columns={2}` for small siblings: Ping's vendors, Database's jobs).
- **button:** `Button`. Tones `primary`, `secondary`, `ghost`, `danger`, `danger-ghost`; sizes `md` (h-10), `sm` (h-8), `field` (h-11, h-10 from `sm`), `icon`. `type` defaults to `button`; a submit says `type="submit"`. `href` renders a link; an absolute http(s) link opens a new tab; a disabled or pending link is an `aria-disabled` span with `role="link"`. `pending` shows a spinner and disables it.
- **field:** `TextField`, `SearchField`, `TextAreaField`, `SelectField` (native), `NumberField`, `NumberCell`, `ReadField`; a labelled field sits in the internal `FieldWell` (label row, control, hint). A `NumberField` is named by its label alone, with range and hint as its description. In it, a comma grouping thousands ("1,000") is a separator, any other comma is a decimal comma, and a first group starting with 0 ("0,500") is always decimal.
- **region:** `RegionField`, an optional country picker: a combobox filter whose highlighted option a screen reader announces, closing on a click outside or blur.
- **file:** `FileField`, one file picker; a read error shows as a `Notice`.
- **chip:** `Chip` with tones `neutral`, `success` (done, live, on), `warning` (attention, pending, fallback), `danger` (failed, blocked). Categories are neutral and told apart by text; the dot marks only something live or running. `StatusChip` draws a ticket status in its catalog colour, at `xs`, in the catalog word's own case; Unknown is the grey box in title case.
- **notice:** `Notice` with tones `error` (`role="alert"`), `warning`, `info` (muted) and `success`. Not dismissible. A note is info, a stop is warning, a done line is success.
- **table:** `Table`, `THead`, `TBody`, `Tr`, `Th`, `Td`. It scrolls inside its card; numbers are right-aligned and tabular; the identity column can be `sticky`.
- **states:** `Spinner`, `Skeleton` (`cards` or `table`, each a `role="status"` region with a hidden label), `PageSkeleton`, `EmptyState`, `PageErrorState`.
- **dialog:** `ConfirmDialog`. Radix loads on first open; focus starts on Cancel; pending disables Cancel and Escape; a failure stays open with a `Notice` and moves focus to Confirm.
- **faq:** `FaqCard`. **save:** `SaveBar` (sticky, card surface, ink Save; states blocked, dirty, saved, clean).
- **controls:** `Switch` (checked is ink), `SwitchRow`, `Checkbox` (picks a row of a list, 44px hit area), `ChoicePill`, `Collapsible` (native `details`, a ChevronRight turned 90°; a URL hash naming its id opens it, a malformed hash is ignored), `CopyIdButton` (says Copied, or Couldn't copy).
- **config** (imported from `admin-ui/config`): `KnobState`, `SaveRow` (the card's footer: a hairline, Save on the left, Saved beside it; `bare` where one Save sits under several cards, Reservations).
- **use-config-editor:** `useConfigEditor`. A good server seed is the config, with no second fetch; only a failed seed re-fetches on mount, and Save waits for it.
- **classes:** the only class strings: `FOCUS_RING_CLASS`, `FOCUS_RING_ON_DARK_CLASS`, `TOUCH_TARGET_CLASS`, the overlay and drawer surfaces, the sticky column classes, and `JUMP_CHIP_CLASS` for jump rows (imported from `admin-ui/classes`).

**Escape hatches:** `className` is for layout only (margin, width, grid), merged with plain `clsx`. There is no tailwind-merge, which would cost every route about 7 KB. Refs forward and native props spread.

**Focus and touch:** every control has the kit focus ring and a 44px hit area. `FOCUS_RING_CLASS` is `outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`. Keep `outline-hidden`, not `outline-none`: in Tailwind v4 only `outline-hidden` keeps a transparent outline under Windows forced colours, where box-shadow rings do not paint. The 2px offset is what makes a pink ring on an ink pill read as a ring rather than a border. `TOUCH_TARGET_CLASS` grows the hit area to 44px and leaves the paint alone.

## The rail and shell

`components/AppShell.tsx` and `components/Sidebar.tsx`:

- From `lg` the rail is a fixed `w-60` column. Below `lg` it is a drawer opened from a sticky top bar; the closed drawer is `inert`, and while it is open the page behind it is `inert`. Escape closes it.
- The rail is dark: rows 40px (44px in the drawer), Phosphor icons, the open row a lighter neutral pill with a filled icon, never pink. Group labels are dimmed, sentence case: Places, People, Payouts, Configurations, System, Activity, with Account at the foot. Only the groups scroll. There is no collapse.
- On top, "Mesita" in Outfit 700 and a dimmed "Admin" (`AdminWordmark`); the word inherits its colour, so it also sits on the light phone top bar. Focus rings on the rail use `FOCUS_RING_ON_DARK_CLASS`.
- Other shared pieces: `PlacesMap`, `GoogleSignInButton`.

## Type: five roles

1. Page title: the band's `h1` (`font-display text-2xl font-semibold tracking-tight`).
2. Card title: `SectionCard`'s (`font-display text-lg font-semibold`), one size on every card.
3. Group label: `type-eyebrow`, drawn by `CardGroup` above cards.
4. Body and help: `text-sm leading-relaxed text-muted-foreground`.
5. Meta: `type-meta` or `type-label`.

The `type-*` utilities are generated from `src/lib/type-roles.ts` ([Type](../brand/type-and-voice.md)). One lead per page: a `Stat` row where a count already shows (Multiple Places, Ping), otherwise the most-used card. At most one `primary` button per card.

## Tokens

The kit's tones wear the brand's [status colours](../brand/colour.md#status-colours): `--success` is `--status-green-foreground` on `--success-subtle` = `--status-green` (6.49:1); `--warning` is `--status-amber-foreground` on `--warning-subtle` = `--status-amber` (8.13:1); a `danger` chip is `--status-red` with its foreground; an error `Notice` stays `--destructive`. These aliases sit after `/* BRAND-TOKENS:END */` and hold no colour of their own. Info has no hue. Display tracking is `--type-tracking-display`, set once on `h1` to `h3` and `.font-display`; kit titles carry no tracking class. `--paper` is declared at the root; `--page` exists only inside `.member-phone`.

**Utilities:** `bg-hero`, `bg-brand` and `bg-pink-gradient` (sign-in, gate and `/brand` only), `shadow-elev` (overlays), `scrollbar-none`, `pb-safe`.

## States

- Clean: Save disabled. Dirty: enabled. Pending: controls disabled, Save loading.
- **Load error: Save stays disabled.** `SaveRow` and `SaveBar` honour `loadError`, pinned by `admin-ui/kit.test.tsx`.
- An error is `Notice tone="error"`. An empty list is `EmptyState`.
- A knob not wired: `KnobState` beside the control (Enforced is a neutral chip with a dot, Fallback is warning, Not wired is neutral).
- A destructive act goes through `ConfirmDialog`. The database reset is `SectionCard tone="danger"` with `Button tone="danger"`.

## On a phone

Inputs render at 16px below `sm`, or iOS Safari zooms the page and never zooms back. Long machine strings (URLs, Google Place IDs) break inside their cell (`overflow-wrap: break-word`) instead of widening the card. The rail opens, closes and navigates at 375px with no sideways scroll.

## The lint guard

`pnpm lint` runs ESLint `no-restricted-syntax` (`apps/web-admin/eslint.config.mjs`) on `src/**` outside `admin-ui/`. It fails, with a `[kit/…]` message naming the replacement: a raw palette colour, an arbitrary colour value, `bg-white`, `text-white` or `bg-black`, any `shadow-`, `bg-pink-gradient`, `bg-brand` or `bg-hero`, a single-literal `rounded-2xl` plus `border` card, a raw `<button>`, `<input>`, `<select>` or `<textarea>`, or an import from `admin-ui/ui/*`. Sign-in, the access gate and `/brand` may keep the brand backgrounds, white text on them and their one shadow (through `OVERLAY_SURFACE_CLASS`).

No exceptions: every file passes, and the one inline disable of the rule is the Google sign-in button (`components/auth/GoogleSignInButton.tsx`, Google's brand rules), named on its line. Lint does not see radius steps, card padding, card-title size, class strings split across `cn()` literals, inline `style={{ color }}` or a `div role="button"`; the kit and PR review hold those.

## Don't

Dark page content · a rose wash on the canvas · a card shadow or a tinted icon chip · a page-local card, button, chip, input, banner, eyebrow, switch row or skeleton · an import from `admin-ui/ui/*` · an ESLint ignore or a second inline disable · a hand-rolled focus ring or a bare `outline-none`.
