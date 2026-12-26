# Rewards: the Story stamp

> Part of [Rewards](README.md).

**State: the rule is built in the database (MESITA-8040); the checking is not.** `reward_story` holds the rule and has a database test. Nothing calls it, no job checks a Story, and no screen offers it to a guest.

## The rule

**A visit with a Story counts two stamps** (Pato, 2026-12-26). After a visit the guest has a set time to post an Instagram Story that tags **Mesita and the place**. Once Mesita has checked the Story, that visit gets a second stamp on the place's card.

- **One card, one kind of stamp.** A Story stamp is a stamp like the visit's.
- **No visit, no Story stamp.** A Story on its own gives nothing.
- **One Story a visit**, and one stamp a Story.
- Never credits, never cash, and the same for every guest: the number of followers does not matter.

This replaces two older plans: one Story, one stamp with no visit (2026-12-23, MESITA-7771), and credits for a Story ([Mesita Stories](../future/mesita-stories.md)). The older plan's three defaults are gone with it: a Story stamp can now fill the card, because the guest was at the place for the visit it follows.

## What is built

`reward_story(visit, story, window_hours)` in `supabase/supabase/migrations/20270211234400_reward_story_stamp.sql`, with `tests/database/reward_story.test.sql`. It is `security definer` and only the service role runs it.

It finds the visit's stamp, locks the card, and answers the first of these that holds:

| Outcome | When | What is written |
| --- | --- | --- |
| `bad_request` | no visit, no Story name, or a window under one hour | nothing |
| `no_visit` | no counted visit has that id | nothing |
| `already_stamped` | that visit already has a Story, or that Story already stamped | nothing |
| `cycle_closed` | the card's reward was given since the visit | nothing |
| `full` | the card is full and waits for Given | nothing |
| `off` | the place's card is not running | nothing |
| `left` | the guest left the card | nothing |
| `too_late` | the window after the visit's stamp has passed | nothing |
| `stamped` | otherwise | one more on the card, and a `story` row |
| `filled` | that stamp reaches the card's number | the same, and a `full` row |

A `story` row on `reward_events` names the visit it follows and keeps the Story's own name in `story_ref`. Two unique indexes hold one Story a visit and one stamp a Story, so two calls that race cannot both stamp.

**The place's Visits number stays true.** It counts `visit` rows, and a Story stamp is a `story` row. The card's count is stamps: visits plus Story stamps.

The window is the caller's to pass, in hours. It is not a number in the database, because it is not decided.

## What a build still needs

- **Story checking, rebuilt.** It was dropped in two steps. The `recheck-stories` job went on 2026-11-22 (`20261122170000_stories_stop.sql`, `20261122180000_stories_backend_gone.sql`). The table `story_mentions`, its functions and the `verify-stories` job went in `20261123230000_vip_back_stories_out.sql`. The table's name is on the dropped-names guard (`_shared/guards/dropped-table-refs.test.ts`), so a new table takes a new name or leaves the guard. It reads Meta's Instagram API: the Story mention webhook on Mesita's account, which `webhook-instagram-message` answers and ignores today.
- **Which visit a Story belongs to.** The checker has the guest's username, from [sign-up](guest-page.md#getting-the-card), and the place. It gives the stamp to that guest's latest visit there that is still inside the window.
- **The words.** "Story" is a [banned word](../vocabulary/banned.md) on a screen until this ships. The card must then say "stamps", not "visits": its count, the owner's "Visits to fill the card", and the column `reward_memberships.visits`.
- **The lists.** Activity's stamps list and the staff's scan read `reward_events` by kind and do not know `story` yet.
- **The mentions are personal data.** Closing an account deletes them with the card ([The model](model.md#the-tables)).

## Not decided

- **How long the guest has to post,** and how long the Story must stay up.
- **How many stamps fill a card.** 5 and 7 were both said, 7 last. The card takes 5, 8 or 10 today.
- **A private Instagram account.** Meta tells Mesita about a mention only when it can see the Story.
- **How the checker knows the place.** Meta says only that @mesita was mentioned. The older build read the picture with an AI model.
- **The guidelines** a Story must follow, and whether the guest must say the post was rewarded. The second is for the lawyer.
