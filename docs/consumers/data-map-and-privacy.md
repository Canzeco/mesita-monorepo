# Data map and privacy

What Mesita holds about a guest, where, and who can see it. In short: the person lives on two rows (`consumers` and `consumer_instagram`), copies of a few facts sit on the records they belong to (a reservation, a bill), another guest sees someone only through Social and only when that person is a Public adult, and the phone number is never shown to another guest. Nothing is deleted on a schedule; a guest's data goes when they close their account.

## What is held

**On `consumers`:** phone, chosen language (`locale`), first and last name (`full_name` derived), `birth_year` (and the legacy `birthday` no app sends), sex, the privacy level (`social_private`), photo URL and its random folder `avatar_key`, member `code`, `plan` and its Stripe subscription columns, `reservation_cap_override`, `pay_method`, `is_test_guest`, `deleted_at`. Column by column: [The account](the-account.md).

**On `consumer_instagram`:** the handle, when it was saved (`instagram_verified_at`), a message proof (`instagram_proved_at`), an optional old follower count with the time it was read, `instagram_handle_shown`, and the photo yes with its last ask. See [Instagram on the account](instagram.md).

**Not held:** live location. Search's camera and bias are per request. A signed-in guest's saved addresses (Home, Work, Hotel, Other: a line and a point) are held until they delete one or close the account ([Map › Saved addresses](../map/saved-locations.md)).

**Copies on other records:** a reservation keeps the guest's name for the booking, a callback phone if an older build sent one (`consumer_phone`), the place's phone and notes; a bill keeps a guest label. A place learns about a reservation only what the voice agent says on the call: the name, the party, the slot and the requests ([Reservations](../reservations/README.md)).

**Admins** are a separate account door (`super_admins`), not this table.

## Who sees what

One surface shows one guest to another: **Social**. A member is Private or Public, set on Me › Profile; a guest under 18, with no year of birth, or the test guest is always Private. The full rule is [Privacy levels](../social/privacy-levels.md).

| Who is looking | What they see | What the guest controls |
| --- | --- | --- |
| Another guest, in Social | A Public member: first name and a circle with age and sex. A Public adult with a saved Instagram: also the photo, the full @handle and its mark (unless another guest proved that handle). A Private member's like is "A private user" and its day; nothing else of them appears. A signed-out visitor sees "Guest", never a name. | Privacy on Me › Profile |
| A place, in Business › Opens and Likes | A Public member who opened or liked it: the first name, the photo and the exact time, and the handle when the member shares it, whole. A member who is not Public: "A private user" and the day, from the next day ([Views](../business-app/views.md#a-private-member)). A signed-out open reads "Anonymous user". | Privacy on Me › Profile |
| A place, in Business › Customers, Bills, Vouchers, Gifts and Reservations | The name of a guest who paid, bought, gifted or reserved there, Private ones included: the place needs it to serve them. Their photo only when Public. | The Privacy window says so |
| A place, in Business › Views | Nobody: `place_impressions` holds only how many times its card was on a screen, per hour, with no member or visitor id. | None needed |
| A place, in Business › Rewards and Activity › Rewards | A guest who holds its visits card: first name and one initial, the card's count, and when they joined, each visit counted and each reward given. No photo, no handle. The staff's scan shows the first name and the count. | Leave this card; the count is kept |
| Anyone with a gift link | The sender's first name and photo, never a handle | Nothing |

Never shown to another guest: the phone, a follower count, a hidden handle, the member number or the account id.

## Hiding one guest

There is no anonymous switch: `appear_anonymous` is retired, and a write that sends it answers 400 `field_removed`. To hide one guest's photo (abuse, a legal request) an operator clears `avatar_url` or soft-deletes the guest. A replaced or cleared photo is deleted from storage with its sizes ([The account](the-account.md#the-photo)).

## Retention and audit

- **No retention schedule.** Rows stay until the guest closes the account ([Closing an account](closing-an-account.md)) or an admin resets the database (`admin_reset_database` truncates guest tables except those listed in `admin_reset_preserve`).
- No job deletes ElevenLabs call records.
- **No audit-log table** for guest data. Reconstruct from row timestamps (`created_at`, `consumer_confirmed_at`…) and the ElevenLabs call history.
