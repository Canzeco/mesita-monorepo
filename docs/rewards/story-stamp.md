# Rewards: the Story stamp

> Part of [Rewards](README.md).

**State: designed, not built.** No table, function, job or screen knows it, and nothing here is offered to a guest. The build is MESITA-7771.

## The rule

**One validated Story, one stamp** on that place's card (Pato, 2026-12-23). Never credits, never cash, and the same for every guest: the number of followers does not matter. It is a third way to earn beside the visit, not a payment, so [the two QR codes](README.md#the-card) stay independent.

Validated means Mesita's bot saw three things: the Story tags **Mesita and the place**, it follows the guidelines, and it was **not deleted**. The guest needs no app. The card on rewards.mesita.ai is enough, and the username is the one typed at [sign-up](guest-page.md#getting-the-card).

This replaces the older idea, credits for a Story ([Mesita Stories](../future/mesita-stories.md)).

## Three defaults

Taken with the plan of MESITA-7785 (2026-12-24). Each can change before a build.

1. **One Story stamp a card cycle.** A second Story in the same cycle earns nothing.
2. **A Story stamp cannot be the one that fills the card.** The last stamp is always a visit, so a full card is always reached at the place, with the staff's scan.
3. **The place cannot turn it off.** A place with a card takes Story stamps.

What the guest reads when a Story would fill the card:

- English: **"A Story can't be your last stamp. The last one is a visit."**
- Spanish: **"Una Story no puede ser tu último sello. El último es una visita."**

## What a build needs

- **Story checking, rebuilt.** It was dropped in two steps. The `recheck-stories` job went on 2026-11-22 (`20261122170000_stories_stop.sql`, `20261122180000_stories_backend_gone.sql`). The table `story_mentions`, its functions and the `verify-stories` job went in `20261123230000_vip_back_stories_out.sql`. The table's name is on the dropped-names guard (`_shared/guards/dropped-table-refs.test.ts`), so a new table takes a new name or leaves the guard. It reads Meta's Instagram API: the Story mention webhook on Mesita's account, which `webhook-instagram-message` answers and ignores today. What the older builds learned is in [Mesita Stories](../future/mesita-stories.md).
- **A `story` kind on `reward_events`**, with the Story's own id, unique, and at most one `story` row a card a cycle.
- **A stamp function** that locks the card and answers one of four outcomes:
  - `written`: the card gains one stamp and a `story` row.
  - `skipped_off`: `instagram_verification` is off. Nothing is read or written.
  - `already_stamped`: this Story already stamped. A second call for the same Story writes nothing.
  - `not_eligible`: no card, a guest who left, a place whose card is not running, a full card, a card one short of full, or a cycle that already holds a Story stamp.
- **The mentions are personal data.** Closing an account deletes them with the card ([The model](model.md#the-tables)).
- **The words.** "Story" is a [banned word](../vocabulary/banned.md) on a screen until this ships; the build takes it off the list.

## The tension: stamps are not visits

Today every count on a card is a visit. `reward_events` ties `visit_id` to the visit kinds (`visit`, `full`, `redeemed`), and the place's statistics count Visits by `kind = 'visit'`. A `story` row names no visit, as `joined` and `left` do, and the place's Visits number stays true.

The card does not. Its count would be visits plus Story stamps, so "3 of 5 visits" would be false. **The card would have to say "stamps", not "visits"**: its title, its count, the owner's "Visits to fill the card" and the column `reward_memberships.visits`. Default 2 keeps one thing simple: `full` always arrives with a visit, so its `visit_id` rule does not change.

## Not decided

- **How long the Story must stay up.** 24 hours is Claude's proposal, not confirmed.
- **How the bot knows the place.** Meta tells Mesita only that @mesita was mentioned. The older build read the picture with an AI model.
- **The guidelines** a Story must follow, and whether the guest must say the post was rewarded. The second is for the lawyer.
