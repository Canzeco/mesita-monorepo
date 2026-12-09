# F3. The rules of the pass

- **Visual only.** No change to an Edge Function call, a server action, a saved value, a route, a rail or menu label, or a test expectation. A pass that needs one of those stops and files its own issue.
- **The page's own directory only.** The session edits the directory in its §F1 row and nothing shared: never `apps/web-admin/src/components/admin-ui/**`, `apps/web-business/src/components/shell/**`, any `ui/**`, or the Monitor frame (`apps/web-business/src/components/place-manage/Monitor*.tsx` and `place-manage/RowModal.tsx`). A kit change belongs to [MESITA-5671](https://linear.app/canzeco/issue/MESITA-5671) or [MESITA-5673](https://linear.app/canzeco/issue/MESITA-5673).
- **Colours and type come from tokens** (§A, §B): no raw palette colour, no hex in a class, no font loaded by the page.
- **Every amount shows its currency**, through `moneyLabel` ([§B3 Voice](brand-type-and-voice.md)).
- **Every status comes from the catalog** in [Tickets](../tickets/README.md), in its colour.
- **Empty, loading and error states exist** on the page, each in the kit's form.
- **One PR, one review.** The session ends with one PR and a short review of what changed as a comment on its issue.
- **Seen on production, undone by a revert.** There are no preview deployments: the page is seen on production after the merge, and a bad pass is undone by a revert PR of that one PR; when the page is broken for people now, roll the app back on Vercel first. The steps are in [Apps](../apps/README.md) §E2 Rollback.
