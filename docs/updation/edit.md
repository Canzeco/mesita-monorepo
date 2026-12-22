# Edit: enable, disable, delete and the write boxes

Edit is what staff do to a place already on Mesita besides refreshing it: **Show** and **Hide** switch whether guests can reach it, and **Delete** archives it for good. All three write one column, `places.status`. Bulk writes, refreshes included, run from Admin › Multiple Places, which confirms paid and destructive runs and never resends a paid write blindly. A hand edit to one place's fields is not Edit: it is the place page's save bar (`business-place-update`, [Places](../places/README.md)). Premier is not an Edit either: only a payment sets it ([Premier](../premier/README.md)); there is no Premier write in Edit.

## Show and Hide

`admin-place-listed-set` (Multiple Places) and `business-place-listed-set` (the place's Special actions card, the phone's Business admin) share one body, `_shared/places/place-listed-handler.ts`. Both are super-admin only. Body `{ placeId, listed: boolean }`; answer `{ ok, listed, state, place }`, the place being the admin place read (reviews without reviewer names or photos).

- **Listed means `status = 'active'`**: the guest RLS policy `places_select_public_visible` reads that (with a profile that is ready, generating or failed), so Hide removes the place from browse, search and shared links at once.
- **Hide writes `paused`**, the reversible state, which reads Hidden. Show writes `active`, which reads Live. The buttons read Enable and Disable until MESITA-7698; the doors and the body key `listed` keep their names.
- A place already where the caller wants it answers success with no write, so a double click is harmless.
- Showing a deleted (archived) place is refused 409 `deleted`: Show cannot bring it back.
- Each change logs `place_listing_changed` and one `edit` operator event (`list` or `unlist`).

## Delete

`admin-place-delete` (super-admin, body `{ placeId }`) is a soft delete through `_shared/places/place-archive.ts`:

1. The SQL function `place_archive` takes the place lock that invite acceptance takes, sets `status = 'archived'`, and revokes the place's team and open invites in one transaction, so an invite accepted at the same moment cannot leave a live editor.
2. The place's voucher and pay switches go off ("Place archived"), so nobody sells through a deleted place.
3. It logs `place_archived` and one `edit` operator event (`archive`), and answers `{ ok, state: 'archived', place }`.

Every step is idempotent: deleting an archived place writes no status and no second event, but closes the team, invites and offers again, so a retry finishes a half-done delete. Archived sits outside the listed set like paused; nothing in the console reverses it. Enrich, Deep Update and the other paid writes never run on an archived place.

## Multiple Places

`/manage-multiple` (`apps/web-admin/src/app/(app)/manage-multiple/`) is one list of places, from Mesita, a Google search or pasted IDs, with one action bar ([Places](../admins/places.md)). `pipeline.ts` holds its writes, always offered, and which places each refuses with an error (`refusal`): **Create** for places Mesita lacks, one call per Google Place ID ([Creation](../creation/doors.md)); **Fast Update**, **Deep Update**, **Rebuild** (places with no owner only), **Show**, **Hide** and **Delete** for the ones it holds.

A run (`run-places.ts`) locks the page. Each ID is resolved to its Mesita place first (`resolveMesitaIds`), and an archived place is never sent to a paid write (Rebuild, Fast Update, Deep Update). CSV exports neutralise cells that start with `=`, `+`, `-` or `@` (`csvCell`). A place's Special actions card (web-business `SpecialActionsCard.tsx`, on the place page's staff-only Admin tab, which Admin › Places opens) runs the same writes on one place: Rebuild, Fast Update, Deep Update, Show, Hide. Places › Find loads the whole catalogue or fails (`listAllPlaces`, `maxDuration = 300`), so a name search never reads a missing batch as "not on Mesita".

## Safeguards

**Confirm before running** (`runConfirm`, `mayRun`): every action but Fast Update asks first, naming the count.

- Create, Rebuild and Deep Update say the run is paid; Rebuild also says places with an owner are skipped.
- Show and Hide say whether guests will see the places.
- Delete says it cannot be undone here, and past 10 places the operator types the count.

**When a batch throws** (a timeout, a dropped answer), the work may have landed. No row reads failed on the throw alone (`batch-throw.ts`): the page looks the places up again before it unlocks, and each row says what that read shows:

- Create: a place now on Mesita reads on Mesita; a missing one reads failed and safe to retry.
- Show, Hide and Delete read `listed` and `archived`, done or failed accordingly.
- Rebuild reads running when the place is enriching.
- Fast Update, Deep Update, and any row the re-check cannot settle, read **unknown**: check the place before retrying.

**Copy failed IDs** copies only failed rows and leaves unknown ones out, so a paid write is never re-sent unchecked; it says they were copied or why the browser refused.
