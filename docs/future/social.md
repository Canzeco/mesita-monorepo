# Social

**State: built, then removed** (Pato, 2027-01-02: remove it "in the big feed and in the place feed", MESITA-8234). Mesita showed its members where the others went. It no longer does, for anyone. The screens, the server code and the data only Social read are deleted. Git still has the code. What guests liked and opened is kept, because other parts of Mesita use it.

## What it is

Social proof. A guest deciding where to eat saw that real people nearby were opening and liking a place. It was activity, not reviews: no comments, no ratings, no followers. Every member who could see Social saw every member who was shown.

## What a guest gets today instead

The heart, a private list of their own likes in Me › Liked, and two totals on a place, Mesita Views and Mesita Likes, which name nobody ([Likes and views](../social/README.md)). The people who run a place still see who opened and liked it, by name when that guest is Public ([Privacy levels](../social/privacy-levels.md)).

## How it worked

| Where | What it showed |
| --- | --- |
| Home › Social | Everyone's likes and opens, one event a row: "Ana liked Cosmo", the time, the distance, the place's photo |
| A place's Social tab, phone and mesita.ai | The same rows for that place only, newest first |
| The person page | One member's name, face and every place they liked or opened, reached from a row |
| The report page | Four reasons and a note, to Admin › Reports |
| The top of a place card, phone | Three faces and "Ana and 12 others like this" |

- **Who was shown.** Public members: first name, age and sex on a coloured circle; with a saved Instagram, their photo and @handle too, until Instagram left the same day ([Gone](../operations/gone.md)). A Private member's like showed as "A private user" with only its day, from the next day, and nothing else of them showed. Minors and guests with no year of birth never appeared.
- **Who could look.** Public adults. A Private guest, a minor or a guest with no year saw a notice instead. A visitor with no account saw "Guest", with age, sex and the day.
- **Blocking** hid two members from each other. It had no button since December 2026.
- **Live.** A like was announced with no name on the shared channel `feed:all`, and the app counted "N new posts" that a tap loaded.

## The feed's numbers

Score = Relevance × Distance × Time, over the newest 500 events. Each part was a curve with a half and an exponent, set in Admin › Discovery › Social. The live values on 2027-01-02, the day they were removed, were the defaults:

| Number | Key in `discovery_config.social` | Value |
| --- | --- | --- |
| Half User Relevance, in Instagram followers | `feedHalfFollowers` | 1,000 |
| User Relevance Exponent | `feedRelevanceExp` | 1 |
| Half Distance, in km | `feedHalfKm` | 10 |
| Distance Exponent | `feedDistanceExp` | 3 |
| Half Time, in hours | `feedHalfLifeHours` | 24 |
| Time Exponent | `feedTimeExp` | 2 |
| Batch Size | `batch` | 20 |

- Relevance = 1 + 1 ÷ (1 + (half ÷ followers)^exponent), from 1 to 2. It was 1 for everyone, since Mesita reads no follower counts.
- Distance = 1 ÷ (1 + (km ÷ half)^exponent), only at a point; in a picked city only its circle counted.
- Time = 1 ÷ (1 + (hours ÷ half)^exponent).

## What was removed

All in git before the merge of MESITA-8234:

- **Phone:** `features/social/` (the feed, a person, a report), the routes under `/social`, the place's tab (`features/place/screens/social.tsx`), the faces on cards (`likes-head.tsx`), the feed's Realtime channel (`useLiveFeed`). Old links open Home.
- **mesita.ai:** `SocialPlaceList.tsx`, `SocialRow.tsx`, `SocialFace.tsx`, `lib/api/activity.ts`.
- **Server:** in `_shared/social/`, `activity-feed.ts`, `activity-cursor.ts`, `person-card.ts`, `place-likers.ts`, `social-blocks.ts` and `social-subject.ts`; in `_shared/discovery/`, `discovery-social-config.ts`; the function `consumer-person-block`.
- **The trigger** `place_activity_to_feed`. No like is announced.
- **Admin:** the Social card on Discovery.

Then, when Pato was asked about the stored data (2027-01-02: "REMOVE IT", MESITA-8244), in migration `20270212012200_drop_social_likers_and_feed.sql`:

- **The newest likers:** the table `place_like_preview`, its trigger and functions, and its reader `place_recent_likers`. They were copies of stored likes.
- **The feed's SQL:** `social_feed_page`, `social_place_page`, `place_activity_history_by`, the two functions that sent to `feed:all`, and `app_config.social_private_likes_since`.
- **The blocks:** the table `social_blocks`, which was empty, in `20270212012300_drop_social_blocks.sql` (MESITA-8245).

## What stays, and why

- **Likes and opens** (`place_activity`, `place_events`, `place_like_counts`). The heart, the private Liked list, both totals and Mesita Business read them.
- **Three functions that answer empty:** `consumer-activity-list`, `consumer-person-get` and `consumer-person-report`. Installed phones still call them ([The three empty answers](../social/the-functions.md#the-three-empty-answers)).
- **The Private or Public setting.** It decides what a place's team sees.

## Why it went

Pato took it out of the minimum product. **Suggestion:** two costs went with it. A feed needs many members before it looks alive, and showing one guest to another is the part of Mesita with the most to protect.

## When to bring it back

Nobody has set the moment. **Suggestion:** when one city has enough guests that its feed would hold a full page from the last week.

## Steps to bring it back

1. Decide which parts return. The faces on cards and the place's tab need far fewer members than Home's feed.
2. Ask who agreed. Guests who signed up after the removal were told no other guest sees what they like or open. Their old likes must not appear under their name without a new yes: change the Privacy window's words and [the privacy page](https://mesita.ai/privacy) first, and show only what was done after.
3. Bring the server code back from git, with the three functions' bodies, and the config's `social` key.
4. Write a new migration with the SQL above, taken from git: the newest likers (fill the table from the stored likes), the feed's readers, the sender and its trigger, and the blocks.
5. Bring back the phone's and mesita.ai's screens, then ask Pato for a phone build.
6. Change `list-catalog-contract.test.ts` and `realtime_feed_topic.test.sql`, which pin that no guest sees a liker and that a like announces nothing.
7. Move these facts back to `docs/social/` and delete this file.

## Open questions

- Should a guest choose to appear, instead of being Public by default?

## Where the detail lives

[Likes and views](../social/README.md) · [Privacy levels](../social/privacy-levels.md) · [Where the data lives](../social/where-the-data-lives.md) · [Discovery](../discovery/README.md).
