# The likes preview on Home

**Feeds are chronological; the likes preview is the one ranked social element** (Pato, 2026-12-04, Genesis J, point 29). Home › Social and a place's own Social tab list events newest first, by time alone (`place_activity_feed`, ordered by `created_at`). There is no follow graph: no guest follows another, and every member who sees Social sees every shown member. The only thing ranked is who a Home place card names as liking it.

**What the card shows** (web `HomeLikesBar.tsx`, MESITA-5687; phone `features/discovery/components/likes-bar.tsx`, MESITA-5717; one sentence, `likesSentence`, in both):

- **No likes**: no bar. A place with no shown like has no preview row, its `likes` is null and the card draws nothing; the same when every member in its stored three has since gone private or closed the account. A Google-only card never shows it.
- **One like**: one face and "Ana likes this".
- **Two likes**: two faces and "Ana and 1 other like this".
- **Three or more**: up to three faces (fewer while a stored member has gone private or closed the account, see Where the data lives) and "Ana and 7,012 others like this", the number being the place's stored total (`place_like_counts`) minus the named member, grouped with commas.
- **Whose name comes first**: the first name of the member with the highest score below, the first face. No other name, no last name, no handle and no follower count is shown or sent. A lead who gave no first name leaves the sentence nameless: the faces and "likes this" / "like this", with no number.
- **A face** is the member's photo, else their initials (first letter of first and last name) in a neutral disc of the same size, else the default no-photo face; never the age and sex disc. The faces come in the server's order; the app never sorts or filters them.
- **The bar** is one line inside the card: the words truncate and the faces keep their size; its accessible label is the same sentence, or "Liked by N people" ("person" for one) when the lead has no name. It is a label, not a link: a tap opens the place. On both web and phone it sits above the Reserve \| Buy Credits row; the phone's map card never shows it.

**How the three are ranked** (MESITA-5601). Each shown like (kind `saved`, not quiet, by a member who is not deleted and not private, `place_like_shown`) scores

`score = 0.5^(age_hours / H) × log10(1 + min(followers, F_max))`

- **Recency**: a like `H` hours old counts half as much as a new one, one `2H` old a quarter.
- **Followers**: the more followers, the higher, up to the cap `F_max`; above it, followers add nothing. The cap is applied in the backend only and never shown to guests.
- **Unknown followers**: a member with no follower count on record, or with no Instagram at all, counts as the unknown value. Set to 0, such a like scores zero and ranks last, by recency among its kind.
- **Where a follower count comes from**: only from the guest's own profile, `consumer_instagram.instagram_followers_count`, stored with the time it was read or not at all (MESITA-5589). There is no scraper and no Instagram integration for guests: nothing reads Instagram, so a handle saved now has no count, and the only counts are the ones already on a profile (10 of 13 Instagram rows on 2026-12-05). A count is never a number the app sent.
- Recency and capped followers are the only inputs; a photo moves no one up. Equal scores go to the newer like, then the member id.

**The three parameters** live in `app_config.discovery_config.social` and are edited in Admin › Discovery (`/filters-config`), the **Social** box, the last box on the page, under **Likes ranking** (MESITA-5588, MESITA-5693). Whole numbers; the admin console and `admin-config-update` refuse a value outside its bounds. On 2026-12-05 none of the three is stored, so each reads its default, which is the live value:

| Admin field | Key | Live value | Bounds |
| --- | --- | --- | --- |
| Half-life (hours) | `halfLifeHours` (H) | 48 | 1–8,760 |
| Follower cap | `followerCap` (F_max) | 10,000 | 1–10,000,000 |
| Followers when unknown | `unknownFollowers` | 100 | 0–100,000 |

The same box holds Latest events shown (`latestEvents`, live 50), Home › Social's length; see Discovery § F.

**Stored, never computed per card**: `place_like_preview` holds each place's three, kept fresh as described under Where the data lives. A saved parameter reaches every preview within 15 minutes, with no deploy.
