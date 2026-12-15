# Edit: enable, disable, delete and the write boxes

Edit is what staff do to a place already on Mesita besides refreshing it: **Enable** and **Disable** switch whether guests can reach it, and **Delete** archives it for good. All three write one column, `places.status`. Bulk writes, refreshes included, run from Admin › Multiple Places, whose boxes confirm paid and destructive runs and never resend a paid write blindly. A hand edit to one place's fields is not Edit: it is the place page's save bar (`business-place-update`, [Atlas](../atlas/README.md)). Premier is not an Edit either: only a payment sets it ([Premier](../premier/README.md)); there is no Premier write in Edit.

## Enable and Disable

`admin-place-listed-set` (Multiple Places) and `business-place-listed-set` (the place's Special actions card, the phone's Business admin) share one body, `_shared/places/place-listed-handler.ts`. Both are super-admin only. Body `{ placeId, listed: boolean }`; answer `{ ok, listed, state, place }`, the place being the admin place read (reviews without reviewer names or photos).

- **Listed means `status = 'active'`**: the guest RLS policy `places_select_public_visible` reads that (with a profile that is ready, generating or failed), so Disable removes the place from browse, search and shared links at once.
- **Disable writes `paused`**, the reversible state. Enable writes `active`.
- A place already where the caller wants it answers success with no write, so a double click is harmless.
- Enabling a deleted (archived) place is refused 409 `deleted`: Enable cannot bring it back.
- Each change logs `place_listing_changed` and one `edit` operator event (`list` or `unlist`).

## Delete

`admin-place-delete` (super-admin, body `{ placeId }`) is a soft delete through `_shared/places/place-archive.ts`:

1. The SQL function `place_archive` takes the place lock that invite acceptance takes, sets `status = 'archived'`, and revokes the place's team and open invites in one transaction, so an invite accepted at the same moment cannot leave a live editor.
2. The place's voucher and pay switches go off ("Place archived"), so nobody sells through a deleted place.
3. It logs `place_archived` and one `edit` operator event (`archive`), and answers `{ ok, state: 'archived', place }`.

Every step is idempotent: deleting an archived place writes no status and no second event, but closes the team, invites and offers again, so a retry finishes a half-done delete. Archived sits outside the listed set like paused; nothing in the console reverses it. Enrich, Deep Update and the paid write boxes never run on an archived place.

## Multiple Places

`/manage-multiple` (`apps/web-admin/src/app/(app)/manage-multiple/`, list in `pipeline.ts`) has five boxes: **Google Search** · **Mesita Search** · **Mesita Create** · **Mesita Edit** · **Mesita Delete**.

- **Google Search** looks Google up; its CSV export neutralises cells that start with `=`, `+`, `-` or `@` (`csvCell`), and its summary names the results Discovery's place rules removed.
- **Mesita Search** lists every place on Mesita, paged and read-only, with a Premier column (Off, Premier or Max), and sends the shown IDs on.
- **Mesita Create** runs Create, one call per Google Place ID ([Creation](../creation/doors.md)).
- **Mesita Edit** holds five writes: Fast Update, Deep Update, Rebuild (places with no owner only), Enable, Disable.
- **Mesita Delete** archives.

The write boxes (`WriteBox.tsx`) share one Google Place ID field; while one box runs, every box is locked. Each ID is resolved to its Mesita place first (`resolveMesitaIds`), and an archived place is never sent to a paid write (Rebuild, Fast Update, Deep Update). `pipeline.test.ts` pins the box list. A place's Special actions card (web-business `SpecialActionsCard.tsx`, on the place page's staff-only Admin tab, which admin Single Place opens) runs the same writes on one place: Rebuild, Fast Update, Deep Update, Enable, Disable. Single Place › Find loads the whole catalogue or fails (`listAllPlaces`, `maxDuration = 300`), so a name search never reads a missing batch as "not on Mesita".

## Safeguards

**Confirm before running** (`confirmFor`, `confirmRun`):

- Create: "Create N places? Each create runs the whole paid build (Google, Apify, Firecrawl, Perplexity and OpenAI)."
- Rebuild: names the paid runs and that owned places are refused.
- Deep Update: names the paid scrapes.
- Enable and Disable: confirm past 10 places.
- Delete: always confirms ("No Undo in this console"), and past 10 places the operator types the count.

**When a batch throws** (a timeout, a dropped answer), the work may have landed. No row reads failed on the throw alone (`batch-throw.ts`): the box looks the places up again before it unlocks, and each row says what that read shows:

- Create: a place now on Mesita reads on Mesita; a missing one reads failed and safe to retry.
- Enable, Disable and Delete read `listed` and `archived`, done or failed accordingly.
- Rebuild reads running when the place is enriching.
- Fast Update, Deep Update, and any row the re-check cannot settle, read **unknown**: check the place before retrying.

**Copy failed IDs** copies only failed rows and leaves unknown ones out, so a paid write is never re-sent unchecked; it says Copied or why the browser refused.
