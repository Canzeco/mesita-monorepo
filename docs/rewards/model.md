# The Rewards model

Four tables hold Rewards (a fifth, `reward_pass_devices`, holds which phones keep the card in Apple Wallet: [The card in a wallet](wallet-passes.md#keeping-the-pass-current)), and the `reward_*` database functions are the only writers. The tables have RLS on and no policy, so no app reads or writes them: every read and write goes through an Edge Function with the service role. The rules of [Rewards](README.md) live in the functions and in one index, so no door can skip them. The migrations are `supabase/supabase/migrations/20270211170000_rewards_model.sql`, `20270211200000_rewards_model_owed.sql` and `20270211234400_reward_story_stamp.sql`; the tests are `supabase/supabase/tests/database/rewards_model.test.sql` and `reward_story.test.sql`.

## The tables

- **`place_rewards`**, one row a place: `visits_to_fill` (always 7, held by a check constraint), `reward_line` (the optional line that names the reward, null by default), `nearby_notice` (on by default) and `enabled`, the place's own switch. No row means the place never set a card up.
- **`reward_memberships`**, one row a guest a place, the card itself: `visits` of `visits_to_fill` in this `cycle`, `last_visit_day`, `full_at` (set while the card is full and waits for Given), `joined_at`, `left_at` (set while the guest has left) and `code_epoch`. The card's target is its own column, 7 on every card.
- **`place_visits`**, the umbrella, one row a guest a place a day: this guest came and was scanned. A second scan the same day joins the row.
- **`reward_events`**, append-only, one row for each thing that happened: `joined`, `visit`, `story`, `full`, `redeemed`, `left`. Each row carries the cycle, the count after the event and the place's calendar day. A `visit`, `story`, `full` or `redeemed` row names its visit in `visit_id`; `joined` and `left` name none. A `story` row is the second stamp of the visit it names and keeps the Story's name in `story_ref` ([The Story stamp](story-stamp.md)); nothing writes one yet. A `visit` and a `redeemed` row also keep `scanner_id`, a random number the scanning browser holds, or null. It is a hint for finding a guest who scans their own card, never a proof, and it goes when its event goes. The owner's four numbers are counts of these rows.

Deleting a place takes its rows with it. Closing a guest's account deletes their cards, events and visits: no money is in them, and the place's counts fall by theirs (`PERSONAL` in `_shared/consumers/delete-history-free.ts`).

## A visit and its two parts

A visit's **reward part** is the `reward_events` rows that name it. Its **bill part** is the guest's `pay_bills` at that place on that calendar day. Activity › Visits joins the two at read time (MESITA-8065; apart from MESITA-7750 until then): `place_monitor_list` takes a seventh argument, `p_rewards`. With it, a day's reward part sits on the first bill the guest paid that place day, as `payload.reward` (`visits`, `visits_to_fill`, `story`, `full`, `given`), else on a row of its own, status `reward`; it is chosen before the cursor and the filters, so it never moves between pages. Without it the rows are the bills alone, which is what every older phone build asks for. `business-place-monitor-list` names it only for a client that sends `rewards: true` where Rewards is on (`_shared/business/monitor-list.test.ts`; pgTAP `visit_parts.test.sql`). Nothing in the money tables points at `place_visits`, so the bill flow and its tables are unchanged. Today only a Rewards scan writes a `place_visits` row; a bill with no such row is still a visit, read from `pay_bills` alone. When the card's scan later opens the bill keypad too, the bill lands on the same day's visit with no change here.

Given on the day the card filled joins that day's visit. Given on a later day is that day's visit, with a reward part and no new count. That day is then spent: a scan after it answers `already_today`, and visit 1 of the new card is another day.

## The functions

All are `security definer`, granted to the service role only, and answer a JSON object with an `outcome`.

- **`reward_place_open(place)`** is whether the place's card is running: `enabled`, and the place neither archived nor closed by Mesita (`places.closed_at`). A place that is only hidden still runs.
- **`reward_settings_save(place, visits_to_fill, enabled, reward_line, nearby_notice, by, expect_updated_at)`** saves the owner's settings; a blank line is none. The number is not read: every card takes 7. With a stamp it saves only while the row still carries it; without one the last save wins. It touches no card. Outcomes: `saved` (with the new `updated_at`), `stale`, `bad_switch`, `line_too_long`, `no_place`.
- **`place_visit_touch(place, guest, day)`** makes the day's visit or joins it, and answers its id.
- **`reward_join(place, guest)`** makes the card with the place's number as it is now and writes `joined`. A guest who left comes back to the same card and count. A place whose card is not running takes no one, except a guest who left with a full card. Outcomes: `joined`, `rejoined`, `already`, `off`, `no_guest`.
- **`reward_leave(place, guest)`** stamps `left_at` and writes `left`. Outcomes: `left`, `already`, `not_member`.
- **`reward_visit(membership, place, scanner)`** is the scan. It locks the card and answers the first of these that holds: a card of another place (`not_member`), a full card (`full`), a place whose card is not running (`off`), a guest who left (`left`), a second scan the same day (`already_today`). `full` comes first because a filled card is owed, so staff can reach Given whatever happened since. Otherwise it adds one visit and writes `visit`; the visit that fills the card also stamps `full_at` and writes `full`. Outcomes when it counts: `counted`, `filled`.
- **`reward_redeem(membership, place, cycle, scanner)`** is Given. It writes `redeemed`, marks the day, then starts the next cycle at zero with the place's number as it is now. It works while the place's card is off or the guest has left. `cycle` is the one the staff saw: the current one redeems; the one just closed writes nothing and answers `redeemed` to the browser that gave it (a retry after a lost answer) and `already_given`, with the time, to any other; anything else is `not_full`. Without a cycle a full card redeems. Outcomes: `redeemed`, `already_given`, `not_full`, `not_member`.
- **`reward_story(visit, story, window_hours)`** adds a second stamp to a counted visit for a checked Instagram Story (MESITA-8040). Nothing calls it yet. Its outcomes are in [The Story stamp](story-stamp.md#what-is-built).
- **`reward_place_stats(place)`** answers `members`, `visits`, `cards_filled` and `rewards_given`.
- **`reward_local_day(place)`** is today on the place's calendar: `places.timezone`, else Mexico City.

## How each rule is held

- **A paid bill is a visit** (One QR, MESITA-8039). No rule of its own: `countBillVisit` calls `reward_visit` with no scanner, after `reward_join` for a guest with no card, so everything below holds it too.
- **One visit a day.** `reward_visit` compares the card's `last_visit_day` with the place's day. A unique index on `reward_events (membership_id, local_day)` for `visit` rows refuses two scans that race. The day the card filled stays counted after Given, so the new cycle's first visit is another day.
- **A Story counts once.** Unique indexes on `reward_events (visit_id)` and `(story_ref)` for `story` rows: one Story a visit, one stamp a Story. Visits are counted by `kind = 'visit'`, so a Story stamp never moves the place's Visits number.
- **A full card counts no more.** `reward_visit` answers `full` before it counts, and a check constraint keeps `full_at` set exactly while `visits` equals `visits_to_fill`.
- **The next cycle.** Only `reward_join` and `reward_redeem` write a card's `visits_to_fill`.
- **One reward a cycle.** `reward_redeem` takes the card's lock, so of two phones pressing Given one gives and the other hears `already_given`. A unique index on `reward_events (membership_id, cycle)` for `redeemed` rows holds it too.
- **The day never goes back.** Given stores the later of the card's day and today, so a place whose timezone moves west cannot count a day twice.

## The card's code

The code on a card names its membership row, so one scan gives the guest and the place. It is signed by the server and carries the card's `code_epoch`; adding one to that column voids every older code of the card. The code is made by the Edge Functions, not stored.

## Not decided here

The Rewards capability is read by the Edge Functions, not by these functions: a database function called with the service role does what it is asked.
