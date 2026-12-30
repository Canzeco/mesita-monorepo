# Rewards: reading the trial

> Part of [Rewards](README.md).

How Mesita tells whether Rewards works at the first places. One query, read only, run by hand in the Supabase SQL editor. Nothing on a screen shows it.

Rewards is off for good (MESITA-8177), so there is no trial to read; this page goes with MESITA-8169.

## The bar

Three to five real places were to be tried (Pato, 2026-12-22). Two figures decide:

1. **Week four:** at least ten different guests with a visit, at three of five places. Read at the end of week four.
2. **Coming back:** of the members who joined at least 30 days ago, 30% have two different visit days within 30 days of joining. Read about day 60.

Both met: open Rewards to every place that asks. One met: fix what the figures point at and read again in 30 days. None met: stop. Tell the places and their members, keep the places on the list for 30 days, then take them off. The numbers are a proposal, not measured anywhere yet.

## The query

Put the places' ids and the first Monday of the trial in the first lines. Test guests are left out.

```sql
with input as (
  select array['11111111-1111-1111-1111-111111111111']::uuid[] as places, date '2027-01-04' as starts
), ev as (
  select e.*, (e.local_day - i.starts) / 7 + 1 as week
  from reward_events e, input i
  where e.place_id = any (i.places) and e.local_day >= i.starts
    and not exists (select 1 from consumers c where c.id = e.consumer_id and c.is_test_guest)
), scanners as (
  select scanner_id, count(distinct membership_id) as cards
  from reward_events where scanner_id is not null group by 1
), firsts as (
  select membership_id, place_id, consumer_id, min(local_day) as day, min(created_at) as at
  from reward_events where kind = 'joined' group by 1, 2, 3
), members as (
  select f.*, (f.day - i.starts) / 7 + 1 as week
  from firsts f, input i
  where f.place_id = any (i.places) and f.day >= i.starts
    and not exists (select 1 from consumers c where c.id = f.consumer_id and c.is_test_guest)
), weekly as (
  select p.place_id, w.week,
    (select count(*) from members m where m.place_id = p.place_id and m.week = w.week) as new_members,
    count(*) filter (where ev.kind = 'visit') as visits,
    count(distinct ev.consumer_id) filter (where ev.kind = 'visit') as guests,
    count(*) filter (where ev.kind = 'full') as filled,
    count(*) filter (where ev.kind = 'redeemed') as given,
    count(*) filter (where ev.kind = 'visit' and s.cards = 1) as one_card_scanner,
    count(*) filter (where ev.kind = 'visit' and ev.scanner_id is null) as unknown_scanner
  from (select unnest(places) as place_id from input) p
  cross join generate_series(1, 8) as w(week)
  left join ev on ev.place_id = p.place_id and ev.week = w.week
  left join scanners s on s.scanner_id = ev.scanner_id
  group by 1, 2
), overall as (
  select p.place_id,
    (select count(*) from members m join consumers c on c.id = m.consumer_id
      where m.place_id = p.place_id
        and (c.created_at at time zone coalesce(pl.timezone, 'America/Mexico_City'))::date = m.day) as new_accounts,
    (select count(*) from members m where m.place_id = p.place_id and (
        exists (select 1 from reservations r where r.consumer_id = m.consumer_id and r.created_at > m.at)
        or exists (select 1 from pay_bills b where b.consumer_id = m.consumer_id and b.paid_at > m.at)
        or exists (select 1 from wallet_purchases w where w.consumer_id = m.consumer_id and w.paid_at > m.at)
        or exists (select 1 from place_activity a where a.consumer_id = m.consumer_id and a.kind = 'saved' and not a.quiet and a.created_at > m.at))) as did_more,
    exists (select 1 from place_credit_lines l, input i
      where l.place_id = p.place_id and l.accepted_at >= i.starts) as took_payments,
    (select count(*) from members m where m.place_id = p.place_id and m.day <= current_date - 30) as cohort,
    (select count(*) from members m where m.place_id = p.place_id and m.day <= current_date - 30
      and (select count(distinct v.local_day) from reward_events v
        where v.membership_id = m.membership_id and v.kind = 'visit'
          and v.local_day between m.day and m.day + 30) >= 2) as came_back
  from (select unnest(places) as place_id from input) p
  join places pl on pl.id = p.place_id
)
select pl.name, w.week, w.new_members, w.visits, w.guests, w.filled, w.given, w.one_card_scanner, w.unknown_scanner,
  o.new_accounts, o.did_more, o.took_payments, o.cohort, o.came_back
from weekly w join overall o using (place_id) join places pl on pl.id = w.place_id
order by pl.name, w.week;
```

## What each column says

| Column | Meaning |
| --- | --- |
| `week` | Weeks of seven days from the start date, 1 to 8 |
| `new_members` | Guests whose first `joined` falls in that week; someone who left and came back counts once |
| `visits` · `guests` | Visits counted, and how many different guests made them: `guests` is the bar's first figure |
| `filled` · `given` | Cards that reached the last visit, and full cards given |
| `one_card_scanner` | Visits counted by a browser that has only ever scanned one card. High beside a low `guests` points at guests scanning themselves. A hint, never a proof |
| `unknown_scanner` | Visits with no scanner id: some phones open the link in a temporary browser |

The rest is for the whole trial, the same on each row of a place: `new_accounts` (members whose Mesita account was made the day they joined), `did_more` (members who later liked a place, reserved, paid a bill or bought credits), `took_payments` (the place accepted a credit line since the start), `cohort` (members of 30 days or more) and `came_back` (those with two visit days in their first 30). The bar's second figure is `came_back / cohort`.

## A sample answer

Made-up guests at one place, run on 2026-12-23:

| week | new_members | visits | guests | filled | given | one_card_scanner | unknown_scanner |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 2 | 2 | 2 | 0 | 0 | 0 | 0 |
| 2 | 3 | 5 | 5 | 0 | 0 | 1 | 1 |
| 3 | 3 | 7 | 7 | 0 | 0 | 2 | 1 |
| 4 | 3 | 8 | 8 | 0 | 0 | 3 | 0 |
| 5 | 0 | 6 | 6 | 1 | 1 | 2 | 0 |

With `new_accounts` 5, `did_more` 0, `took_payments` false, `cohort` 9 and `came_back` 7. Eight guests in week four misses the first figure; 7 of 9 back meets the second.
