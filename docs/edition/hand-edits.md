# Every hand edit and its limits

Each field a person changes by hand, who may change it, the rules it must pass, and where each rule lives. **Edition** marks a rule set on Admin › Settings › Places › Edition; **constant** marks a rule in code, with the reason it stays there.

## Who edits what

- **A place's profile**: owners and editors (live `place_members` row) and super-admins, all through Business, web and phone, by two doors: `business-place-update` (the save) and `business-place-photo-upload`. Admin has no profile editor of its own: a place's name in Admin opens Business. An owner or editor may send only the fields a guest reads, plus the Reservations switch and phone (`OWNER_WRITABLE_FIELDS` in `_shared/places/place-update-apply.ts`); any other key refuses the whole save with 400 `not_owner_field`. A super-admin writes as Admin does and may also set `prepay_enabled`. A viewer gets 403 `viewer_only`; anyone else gets 404.
- **A guest's own profile**: only that guest, in the phone app, through `consumer-profile-update` and `consumer-instagram-claim`. The guest web edits no profile.
- **Admin by hand**: only switches and notes (listed, closed, offers off, each note at most 500 characters), never profile fields.

## A place's profile

| Field | Rules today | Where it lives |
|---|---|---|
| Name | Not editable: it is Google's name | constant (Create owns it) |
| Description | At most **2000** characters after trimming; blank clears; safety check on the text | **Edition**; safety check: Edition |
| Tags | A list, de-duplicated, at most **20**, each a known tag | **Edition**; known tags: DB trigger |
| Families | A list, at most **7**, each one of the 25 | **Edition**; the database refuses more than 7 whatever the setting |
| Gallery photos | At most **10**; each already in the gallery or this place's own upload; https only | **Edition**; origin rule: constant |
| Photo upload | At most **8 MB**; JPG, PNG or WEBP by its bytes; safety check before it is stored | Edition (size, check); type: constant; bucket 8 MB ceiling |
| Profile picture | One of the gallery or the place's own uploads; blank follows the cover | constant |
| Hours | Each day a list of shifts `HH:MM`, at most 6 a day, open ≠ close; overnight allowed | constant: the shape of the data |
| Phone | Starts with `+`, 10–15 digits | constant: a phone number's format |
| Website, Instagram, Facebook, WhatsApp, OpenTable, Uber Eats | https, at most 2048 characters, each channel on its own host | constant: link format |
| Menu PDF and menu rows | PDF name at most 80, at most 20 rows, row names cut to 80; safety check on the names | constant: no editor in Business sends them today |
| Reservations on/off, booking phone | A switch; the phone as above (ten bare digits read as +52) | constant |
| Price level, address, category, Google links | Not editable | Google owns them |

Saves have no rate limit. A changed Instagram or Facebook link starts Update Reviews at most once in 10 minutes per place: that is [Updation](../updation/README.md)'s rule, not an edit rule.

## A guest's own profile

| Field | Rules today | Where it lives |
|---|---|---|
| First and last name | Trimmed and cut to **60** characters; a half sent blank is refused; safety check on both | **Edition**; safety check: Edition |
| Photo | Uploaded by the phone, at most 2 MB (the phone shrinks it to 512 px); JPG, PNG or WEBP; safety check on the save that points the profile at it | bucket 2 MB: constant; safety check: Edition |
| "Use my Instagram photo" | Needs a handle; adults only; at most once every **60** minutes | **Edition**: each tap pays for a fresh copy |
| Instagram handle | Instagram's own format, 1–30 of `a-z 0-9 . _` | constant: Instagram's rule |
| Privacy (Private or Public), show my Instagram | One of the levels; minors stay Private; showing needs a verified handle | constant: privacy law |
| Birth year | 1900 to this year, at least 14; a minor cannot change it | constant: legal |
| Sex, language | A fixed list | constant |
| Phone | Starts with `+`, 8–15 digits | constant |

## The limit settings

| Setting | Default | Range | Why the range |
|---|---|---|---|
| Largest photo upload | 8 MB | 1–8 | the `place-images` bucket takes 8 MB at most |
| Most gallery photos | 10 | 1–10 | 10 is the gallery's cap everywhere, Enrich included |
| Longest description | 2000 characters | 100–2000 | 2000 is the description's cap everywhere, Enrich included |
| Most tags | 20 | 1–20 | 20 is the tag cap everywhere |
| Most families | 7 | 1–7 | the database refuses more than 7 |
| Longest guest name | 60 characters | 10–60 | 60 is what the sign-up screen allows |
| Wait between Instagram photo copies | 60 minutes | 10–1440 | each copy is a paid read |

A lower setting applies to the next save. A place that already holds more tags or families than the setting keeps them until it saves; the editor then offers only as many as the setting allows. Business reads the limits from `business-place-get`, so its counters follow the page.
