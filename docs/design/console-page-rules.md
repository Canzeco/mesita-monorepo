# The rules every console page holds (§F3)

Every page of Admin (`apps/web-admin`) or Mesita Business (`apps/web-business`) holds these rules, and a change to how a page looks keeps them. Code comments cite this page as "Design §F3". Before changing a page, read [admin.mesita.ai/brand](https://admin.mesita.ai/brand), then [Brand](../brand/README.md), then the app's map: the [web-admin design map](design-map-web-admin.md) for Admin, [the console kits](console-kits.md) for Business.

- **A look change is visual only.** It changes no Edge Function call, server action, saved value, route, menu label or test expectation. A change that needs any of those is its own issue.
- **A page edits its own directory** (its row in [the console pages](console-pages.md)), never the shared kits: `apps/web-admin/src/components/admin-ui/**`, `apps/web-business/src/components/shell/**`, any `ui/**`, or Business's Monitor frame (`components/place-manage/Monitor*.tsx` and `RowModal.tsx`). A kit change is its own issue, because every page inherits it.
- **Colours and type come from tokens** ([the theme law](../brand/theme-law.md), [colour](../brand/colour.md), [type](../brand/type-and-voice.md)): no raw palette colour, no hex in a class, no font loaded by the page.
- **Every amount shows its currency** through `moneyLabel` ([voice](../brand/type-and-voice.md#voice-b-voice)).
- **Every status comes from the ticket catalog** ([Tickets](../tickets/README.md)), drawn in its [status colour](../brand/colour.md#status-colours) by the kit's `StatusChip` (Admin) or `StatusBox` (Business).
- **Empty, loading and error states exist** on the page, each in the kit's form.
- **Nothing scrolls sideways at 375px,** and every control is a 44px touch target with the kit focus ring.
- **Seen on production, undone by a revert.** There are no preview deployments: a page is seen on production after its merge, and a bad change is undone by a revert PR of that one PR. When the page is broken for people right now, roll the app back on Vercel first. The steps are in [Operations › Rollback](../operations/rollback.md).
