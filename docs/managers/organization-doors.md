# The organization doors: what each answers

The calls behind [Organizations](organizations.md) and [Joining, moving, taking out](joining-and-handing-over.md): every refusal, the numbers behind them, and the weekly check that the data is right.

Every answer is `{ ok: true, … }` or `{ ok: false, code, error }`, where `error` is the sentence a person can read. A malformed id is a 400 with no code, except where the table says so. A 500 carries a `request_id` that finds its line in the function's log, never the database's words.

One word each: an owner **moves** a place (to another person) or **removes** it (it leaves with nobody); a removed place whose guests still hold credit is **Closing**. Mesita staff **transfer** a place.

**`business-organization-place-move`** (`offer`, `cancel`, `accept`, `decline`)

| Code | Status | When | What the page does next |
|---|---|---|---|
| `bad_place_id`, `bad_action` | 400 | the call is malformed | nothing: a bug in the caller |
| `bad_email` | 400 | no email, or not one | keeps the dialog open on the field |
| `yourself` | 400 | the email is the owner's own | the same |
| `not_found` | 404 | not the caller's place | shows the sentence |
| `closing` | 409 | the place is Closing | shows the sentence: Keep it first |
| `credit` (`owed_cents`, `currency`) | 409 | guests hold credit, or a payment is open | leads to Remove |
| `too_many` | 429 | 10 offers in 24 hours | shows the sentence |
| `no_offer` | 409 | cancelled, or made to another email | says to check the Google account |
| `expired` | 409 | the offer is over 30 days old | the owner sends it again |
| `too_soon` (`opens_at`) | 409 | accepted within 24 hours of the offer | says when it opens |
| `changed` (`owed_cents`, `currency`) | 409 | the credit is not what the dialog showed | shows the new amount and asks again |
| `in_flight` | 409 | a payment is open at this moment | shows the sentence: try in a few minutes |
| none | 500 | the write could not be confirmed | reloads before saying anything |

```
{ "place_id": "…", "action": "offer", "email": "ana@example.com" }        → { "ok": true, "email_sent": true }
{ "place_id": "…", "action": "cancel" }                                   → { "ok": true }
{ "place_id": "…", "action": "accept", "owed_cents": 0, "currency": null } → { "ok": true, "already": false, "owed_cents": 0, "currency": "mxn" }
{ "place_id": "…", "action": "decline" }                                  → { "ok": true }
```

**`business-organization-place-remove`** (`close`, `cancel`) answers `outcome`: `removed`, `closing` (with `owed_cents`, `currency`) or `open`.

| Code | Status | When | What the page does next |
|---|---|---|---|
| `bad_action` | 400 | the call is malformed | nothing: a bug in the caller |
| `owner_only` | 403 | an editor or a viewer | shows the sentence |
| `not_found` | 404 | no such organization or place here | shows the sentence |
| `changed` | 409 | its places changed meanwhile | asks for a reload |
| none | 500 | the write could not be confirmed, or a read failed | shows the sentence, which says which of the two it was |

**`business-organization-team-set`** (`role`, `remove`, `invite`, `cancel`, `accept`, `decline`, `leave`)

| Code | Status | When | What the page does next |
|---|---|---|---|
| `bad_action`, `bad_role`, `bad_email` | 400 | the call is malformed | keeps the form open |
| `self` | 400 | inviting your own email | keeps the form open |
| `no_places` | 400 | the organization holds none | asks to add a place first |
| `owner_only` | 403 | an editor or a viewer | shows the sentence |
| `not_found` | 404 | the person, invite or request is gone | shows the sentence |
| `cannot_change_owner` | 409 | the person is the owner | shows the sentence |
| `already_invited`, `already_member` | 409 | that email is invited or on the team | keeps the form open |
| `changed` | 409 | its places changed meanwhile | asks for a reload |

**`business-organization-set`**: `bad_name` and `bad_logo` 400, `owner_only` 403, `not_found` 404. **`business-organization-logo-upload`**: `not_a_photo` and `photo_too_large` 400 (413 when the body is too big to read), `owner_only` 403, `not_found` 404, `photo_refused` 422, `photo_check_unavailable` 503. **`business-organization-get`**: `not_found` 404, also for a stranger. **`business-owner-transfer`** (staff) is in [Handing the place over](changing-the-team.md#handing-the-place-over).

## The numbers

| What | How much |
|---|---|
| Organizations a person has | 1 |
| An offer can be accepted after | 24 hours |
| An offer ends after | 30 days |
| Offers an owner makes | 10 in 24 hours |
| A join request ends after | 30 days |
| Asking again after a decline | 30 days |
| New join requests a place takes | 10 in 30 days |
| An invite ends after | 14 days |

## The weekly check

The doctor runs this read-only query every week. All three counts must be `0`; any other number is a P1 that names its repair.

```sql
with seats as (
  select place_id, consumer_id, role from public.place_members
   where revoked_at is null and expires_at > now()
), owners as (select * from seats where role = 'owner')
select
  (select count(distinct o.consumer_id) from owners o
    where (select count(*) from public.organizations g where g.owner_id = o.consumer_id) <> 1) as owners_without_one_organization,
  (select count(*) from owners o
    where not exists (select 1 from public.organization_places p join public.organizations g on g.id = p.organization_id
                       where p.place_id = o.place_id and g.owner_id = o.consumer_id)) as owned_places_misfiled,
  (select count(*) from (
     select p.organization_id, s.consumer_id
       from public.organization_places p join seats s on s.place_id = p.place_id and s.role <> 'owner'
      group by 1, 2
     having count(*) < (select count(*) from public.organization_places a where a.organization_id = p.organization_id)) x) as people_at_some_places;
```

- `owners_without_one_organization`: run `organization_ensure(person)`.
- `owned_places_misfiled`: the trigger `place_members_organization` did not run; find the write that skipped it.
- `people_at_some_places`: change the person's role on the organization's page, which writes it at every place; then find the write that left them out.
