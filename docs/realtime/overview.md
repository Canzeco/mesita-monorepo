# How Realtime works

Realtime is Supabase Realtime Broadcast used as a doorbell: a writer rings a topic, every screen joined to it re-reads through its Edge Function. This page covers the topics and who may hear them, what an event carries, who publishes, the two flags, what happens when the socket drops, the plan's limits and the checklist for turning the `realtime` flag on.

## The topics and who may hear them

| Topic | Kind | Who may join | Policy |
| --- | --- | --- | --- |
| `user:<auth user id>` | private | only that signed-in guest | migration `20270126090400_realtime_guest_topic.sql` |
| `place:<place id>` | private | a live `place_members` row of that place, or Mesita staff (`is_super_admin()`) | `public.realtime_place_listener(topic)`, migration `20270126091400_realtime_place_topic.sql` |
| `feed:all` | private, shared | any `authenticated` user | migration `20270126091800_realtime_feed_topic.sql` |
| `bill:<channel_key>` | public | whoever holds the bill's 128-bit key | none; the key is the secret ([The bill topic](bill-topic.md)) |

On the three private topics, Broadcast is the only extension allowed: Presence is closed, there is no insert policy (so no client can send), and `anon` joins nothing. `realtime_place_listener` is a security-definer function that checks the topic's shape before casting it to a uuid. Realtime checks a policy only at a join and at a token refresh, so a member removed from a place keeps a channel already joined until one of those.

The topic names are built in `supabase/supabase/functions/_shared/core/realtime.ts`: `userTopic`, `placeTopic`, `billTopic`. Ids are lower-cased. `feed:all` has no builder there: the database publishes it, and the phone names the string itself (`FEED_TOPIC`, `apps/mobile/shared/src/lib/realtime/live-channel.ts`).

## What an event carries

Every event uses the Broadcast event name `change`.

- On `user:`, `place:` and `feed:all`: `{ kind, id? }`. `kind` is a short lowercase word (`^[a-z][a-z0-9_]{0,39}$`), `id` a row's uuid. `userEventPayload` rebuilds the payload from those two fields alone, so nothing else can ride along; a payload that fails the check is not sent.
- On `bill:`: `{ version }`, the bill's version number.

A screen treats every event as "read again". The kinds in use are listed in [Events and who hears them](topics.md).

## Who publishes

- **Edge Functions**, on the guest and place topics, through `publishToUser(admin, userId, event)` and `publishToPlace(admin, placeId, event)` in `_shared/core/realtime.ts`. Each is one HTTP call to Realtime's broadcast endpoint (`channel.httpSend`) with the service key: no socket, no database row. A publish gives up after 2 seconds, answers true or false, logs a failure and never throws, so a failed publish never fails the write that caused it. Place writers call `tellPlace` / `tellPlaces` (`_shared/business/place-live.ts`), which look up the row's place when the writer does not hold it.
- **The database**, through `realtime.send` inside the writer's transaction: the guest's `balance`, `purchase` and `notification` events, the `feed` event and each bill's `{ version }`. The message row goes into `realtime.messages` and Realtime broadcasts it from the WAL, so a rolled-back write announces nothing. The senders live in schema `internal`, off the public RPC surface (migration `20270126092900_realtime_helpers_internal.sql`), and client roles cannot call them.

## The two flags

Both are keys of `app_config.feature_flags`, read by `flagOn` (`_shared/core/flags.ts`) and, in SQL, by `internal.realtime_flag_on()` and `internal.bill_realtime_on()` with the same rule: on only for the boolean `true`. A flag changes by a migration; see [Feature flags](../operations/feature-flags.md).

- **`bill_realtime` is on** (migration `20270126094100_bill_realtime_on.sql`). It gates the bill topics. Off is the kill switch: the database sends nothing, no door answers a topic, and both Pay Bill screens run on their 5-second read alone.
- **`realtime` is off** until Realtime is enabled for the Supabase project. `20270201020000_realtime_on.sql` (MESITA-5915) turned it on, but the project refused every join (`RealtimeDisabledForTenant`, about 2,300 a day), so no live update ever arrived; `20270201140300_realtime_off_until_enabled.sql` (MESITA-6820) turned it off again. To turn it on: enable Realtime in Supabase › Project Settings › Realtime, then follow [Turning the `realtime` flag on](#turning-the-realtime-flag-on). It gates the guest, place and feed topics: `publishToUser` and `publishToPlace` send, the database triggers send, `consumer-profile-get` answers `flags.realtime: true` so the phone opens the guest's channel while in front, and `business-identity-get` lets web-business and the phone's Business side open the place's channel. Off is the kill switch, one more migration: nothing is sent, no app opens a guest, place or feed channel, and every screen runs on its timed reads. No send can fail a write: `realtime.send` turns every error into a warning, and `publish` returns false.

## When the socket drops

Nothing is lost that matters, because every listening screen keeps a timed read.

- realtime-js reconnects a dropped socket and rejoins by itself. Each rejoin after the first tells every listener to re-read once (a resync), because events sent while away are gone.
- A channel the server closes is not rejoined by the library; the phone and the waiter's page open a fresh one with backoff, 1 second doubling to 30.
- While a guest's channel is joined, the phone also re-reads every listener once every 5 minutes (`SAFETY_MS`), in case the database dropped an event.
- The fallback reads slow down while a channel is joined and speed back up when it is not. The exact cadence of each screen is in [Events and who hears them](topics.md).

## The plan's limits

Supabase Pro: 500 concurrent connections, 500 messages a second, 500 channel joins a second, 100 channels per connection, 3,000 KB per Broadcast (10,000 connections and 2,500 messages a second with the spend cap off). The first limit met is connections, at about 500 guests with the app open at once. The phone closes its socket in the background, so a phone in a pocket holds no connection.

## Daily partitions

Realtime stores messages in daily partitions of `realtime.messages` (`messages_YYYY_MM_DD`, UTC) and creates them itself while clients connect; a migration cannot, because its role does not own the table. Without today's partition, `realtime.send` logs a warning and drops the message, and Realtime's authorization probe has nowhere to go. `internal.realtime_partition_ready(ts)` answers whether the partition for a time exists.

## Turning the `realtime` flag on

First done by `20270201020000_realtime_on.sql`, undone by `20270201140300_realtime_off_until_enabled.sql` because Realtime was disabled for the project. Step 0 next time: Supabase › Project Settings › Realtime is enabled. On 2026-12-13, before it, production's newest partition was `messages_2026_06_08`, so step 1 answered false: today's partition appears once a client connects after the deploy, and steps 3 and 4 are observed on Pato's phone. The same order serves turning it on again after a rollback:

1. As the service role, `select internal.realtime_partition_ready(now()), internal.realtime_partition_ready(now() + interval '1 day')` answers true twice. If not, connect one client so Realtime creates them, and check again.
2. Turn the flag on with a migration on `app_config.feature_flags`.
3. A signed-in guest's channel joins `user:<id>` and `feed:all`.
4. A like and a wallet write each produce a row in today's partition and reach the screen.

## Where the code lives

- Server: `supabase/supabase/functions/_shared/core/realtime.ts`, `_shared/business/place-live.ts`, `_shared/bills/pay-bill.ts` (`liveBillTopic`), `_shared/core/flags.ts`.
- Database: the migrations named above, `20270126092400_realtime_guest_balance.sql`, `20270126092500_realtime_notification_badge.sql`, `20270126092600_bill_realtime_topic.sql`.
- Phone: `apps/mobile/shared/src/lib/realtime/` ([The phone's client](phone-client.md)).
- Business console: `apps/web-business/src/lib/realtime/`.
- Waiter's page: `apps/web-service/src/lib/bill-live.ts`.
- pgTAP: `realtime_feed_topic`, `bill_realtime_topic`.
