# Reviewing requests

Mesita staff work the hand checks in two places. **Admin › Revisions › Verifications** in the admin console lists every request across places, with the WhatsApp number to write to; it only lists. The decision is made on the place's own **Admin** page in Mesita Business, in its Verification card: Approve, or Reject with a note to the person. Both read the same queue, and a decided request leaves both on their next load.

## The cross-place queue: Admin › Verifications

The page is `apps/web-admin/src/app/(app)/verifications/` (Revisions in the sidebar). It reads `admin-verifications-list`, super-admin only (403 otherwise), which runs `listPendingVerifications` in `_shared/business/place-verification.ts`:

- The oldest 200 pending requests (`PENDING_CAP`), oldest first. One extra row is read to know whether more wait; the answer's `more` is true only then, and a notice says so.
- Each request carries the person's phone, Instagram handle and member number from their guest account, the place's name, `whatsapp_url` (the `wa.me` link built from the stored E.164 number, null when there is none) and `place_has_owner` (the place already has a live owner).

The answer's shape is one type, `PendingVerification`, in `_shared/business/pending-verification.ts`. That file imports nothing, so the admin console imports it by path and never copies its fields.

It is one table (MESITA-7449): waiting requests first, then the newest 50 decided (`listDecidedVerifications`). The columns are the place, State (Waiting, Approved or Rejected), the person, the role they ask for ("asks the owner" when the place already has one: approving asks that owner), WhatsApp, the note, and the day they asked, or the day it was decided. WhatsApp opens the chat where staff write to the person by hand; a number with no country shows with no link. The one button is **Review**, which opens the place's Admin page, or **Open** once decided. A failed read shows the error and Reload.

## Deciding: the place's Admin page

The Admin page is staff only: `apps/web-business/src/app/(console)/places/[id]/admin/page.tsx` on the web (an owner who opens it lands on Profile), and `apps/mobile/business/src/features/business/screens/admin-screen.tsx` on the phone. Its **Verification** card ("Requests to run this place, and reports from the claim window. Approve or reject each.") reads `business-verifications-list` with `place_id`, which returns the place's live seats and its pending requests, oldest first, each with the person's phone, handle and member number. A tag counts what waits. The web card is `apps/web-business/src/components/admin/VerificationQueue.tsx`.

Each request is one card: the name and role, "Asked <date>", the person's phone, handle and member number, a WhatsApp link, the note in a quiet box, a field "Note to the guest (shown if you reject)", then **Approve** and **Reject**.

- **Approve** asks first: "Approve this request? <name> (<role>) works at <place> and becomes its owner. If it already has one, that owner is asked instead and nobody joins yet." On the web this is the kit's confirm dialog, which keeps a refused approval inside the dialog; on the phone it is a system alert. No note goes with an approval.
- **Reject** sends the typed note at once.

The same page holds the Team card with the staff-only Revoke on the owner ([Managers › The Team card](../managers/the-team-card.md)).

## The decision door

`business-verification-decide` is super-admin only (`requireBusinessSuperAdmin`). For a request it takes `{ request_id, decision: "approve" | "reject", note? }`; the note is at most 500 characters. (Its third use, revoking a seat, is [Managers › Changing the team](../managers/changing-the-team.md#mesita-staff-revoke-a-seat).) For a request it calls one SQL function, `place_verification_request_decide`, through `decideVerificationRpc` (`_shared/business/place-managers.ts`, which sends a revoke to `place_member_revoke` instead), which under the place lock:

- **Approve:** `place_verification_request_decide` calls `internal.place_verification_grant` with method `review`, the request's id, the reviewer's email and the note. That closes the request as `approved` and writes the seat ([What an approval writes](approval.md)). The answer is `{ ok: true, role }`, or `{ ok: true, role: null, ask }` when the place already had an owner: they get a request and an email, never a new editor.
- **Reject:** sets the request `rejected` with `decided_at`, the reviewer's email and the note as `decision_note`.
- **Either:** writes one `admin_operator_events` row in the same transaction (`verb` `update`, `source` `business-verification-decide`, `detail` with the decision, request, person, role and note).

A request already decided answers 409 `not_pending`, "This request was already decided", so two staff deciding at once cannot both win. An approval that made the person the owner also writes `claim_verified` on their open upgrade flow for the place, best effort.

Neither decision sends anything. The person sees the result on Business › Places, and any message on WhatsApp is written by hand.

`business-verifications-list` without `place_id` also returns the whole cross-place queue, as `admin-verifications-list` does; the apps call it only with a place.
