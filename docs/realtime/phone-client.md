# The phone's client

How the phone app (`apps/mobile`) listens. One socket, one channel per guest, open only while the app is in front, and every screen listens through that one channel. With the `realtime` flag off (it is off in production until Realtime is enabled for the project, MESITA-6820, [How Realtime works](overview.md#the-two-flags)), signed out, or the socket down, every screen runs on its timed reads.

## One folder, one socket

Everything lives in `apps/mobile/shared/src/lib/realtime/`. A test, `no-other-channel.test.ts`, fails if any other file of the app opens a channel. Screens listen through hooks (`useLiveEvent`, `useLiveFeed`, `useLivePlace`, `useLiveBill`), never through a channel of their own. All channels ride the app's one Supabase client, so a guest holds one Realtime connection.

`live-channel.ts` is framework-free on purpose: `LiveChannel` joins a topic and hands each event to `LiveListeners`, a registry of handlers by kind that outlives any one channel. A payload that is not `{ kind, id? }` is dropped (`liveEventFrom`). `provider.tsx` wires it to React.

## When the guest's channel is open

`RealtimeProvider` is mounted in the root layout (`src/app/_layout.tsx`). It opens one private channel on `user:<auth user id>` only when all of these hold:

- the guest is a member past onboarding (the gate is open);
- `consumer-profile-get` answered `flags.realtime` true;
- the app is in front. "Inactive" (the notification shade, the app switcher) still counts as in front; only the background closes.

Going to the background closes the channel, and removing the last channel closes the socket, so a phone in a pocket holds no connection. Back in front a fresh channel opens, and once it joins, every listener re-reads once: what was said while away is lost. Sign-out closes the channel at once.

## Rejoins and safety reads

- realtime-js reconnects a dropped socket and rejoins by itself. Every `SUBSCRIBED` after the first tells every listener to re-read once (`resync`).
- When the server closes a channel, `LiveChannel` opens a new one with backoff, 1 second doubling to 30 (`RETRY_FIRST_MS`, `RETRY_MAX_MS`).
- A channel the app removed is never joined again. realtime-js keeps a removed channel in its list until the server answers the leave and hands that same dead channel back meanwhile; the app remembers removed channels (`removalOf`, `removeNow`) and waits for the removal before asking again. Without this, a quick background-and-back would join the dying channel and hear nothing.
- While the guest's channel is joined, every listener also re-reads once every 5 minutes (`SAFETY_MS`), in case the database dropped an event for want of a daily partition.

## Who listens on the guest's channel

The root layout runs `useReservationsLive` and `useWalletLive` once each. The notification badge folds a burst of `notification` events into one read per query client, however many screens show the count. The place screen's money read and Buy credits listen too. What each does with its events is in [Events and who hears them](topics.md).

## The feed's channel

Home › Social and a place's Social tab hold a second channel on `feed:all`, on the same socket, only while a feed is on screen (`useLiveFeed` with `useIsFocused`). Home stays mounted under the other tabs and under pushed screens, so leaving it releases the feed channel and coming back rejoins it and reads the list once. The provider counts holders and closes the feed channel when the last one lets go. The feed channel has no safety read, because a re-read would move the list under the guest.

## The place's channel on the Business side

The phone's Business side joins `place:<place id>` through `useLivePlace` (`lib/realtime/use-live-place.ts`), on the same socket, while a Monitor list or Customers is on screen, the app is in front and the business identity's `flags.realtime` is on. See [Events and who hears them](topics.md#the-places-topic-placeplace-id).

## The bill's channel

The Pay Bill QR screen joins its bill's public topic through `useLiveBill` (`lib/realtime/use-live-bill.ts`, `bill-channel.ts`), on the same socket and only while the app is in front. See [The bill topic](bill-topic.md).

## The flag's freshness

The profile that carries `flags.realtime` is a persisted read. It is discarded on every new app update or backend contract (`dataVersion`, `lib/build.ts`), and a kept one is past its stale time, so a cold start reads the current flags.
