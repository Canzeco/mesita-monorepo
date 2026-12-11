# F3. The rules every console page holds

A page of Admin (`apps/web-admin`) or Mesita Business (`apps/web-business`) holds these, and a change to how one looks keeps them. Read [admin.mesita.ai/brand](https://admin.mesita.ai/brand) first, then §B, then the app's design map (§C for Admin; for Business, its shell and tokens, §F5).

- **A look change is visual only.** It changes no Edge Function call, server action, saved value, route, rail or menu label, or test expectation. One that needs any of those is its own issue.
- **A page edits its own directory** (its §F1 row), not the shared kits: `apps/web-admin/src/components/admin-ui/**`, `apps/web-business/src/components/shell/**`, any `ui/**`, or the Monitor frame (`apps/web-business/src/components/place-manage/Monitor*.tsx` and `place-manage/RowModal.tsx`). A kit change is its own issue, because every page inherits it (§F5).
- **Colours and type come from tokens** (§A, §B): no raw palette colour, no hex in a class, no font loaded by the page.
- **Every amount shows its currency**, through `moneyLabel` ([§B3 Voice](../brand/type-and-voice.md)).
- **Every status comes from the catalog** in [Tickets](../tickets/README.md), in its colour ([§B2](../brand/colour.md)).
- **Empty, loading and error states exist** on the page, each in the kit's form.
- **Nothing scrolls sideways at 375 px**, and every control is a 44 px touch target with the kit focus ring.
- **Seen on production, undone by a revert.** There are no preview deployments: the page is seen on production after the merge, and a bad change is undone by a revert PR of that one PR; when the page is broken for people now, roll the app back on Vercel first. The steps are in [Apps › Rollback](../operations/rollback.md).

The design pass that gave each console page its own session (MESITA-5531) ended on 2026-12-08; its results are §F4 and §F5.
