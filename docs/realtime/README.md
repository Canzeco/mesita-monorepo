# Realtime

Realtime is how a Mesita screen learns, without being reloaded, that something it shows has changed: a booking confirmed, credit arrived, a bill paid, a new like in the feed. It runs on Supabase Realtime Broadcast. The server sends a tiny message on a named topic, and every screen joined to that topic hears it.

The one idea to hold: **an event is a nudge, never data.** It says "something of this kind changed" (`{ kind, id? }`, or `{ version }` for a bill) and nothing else: no amount, no status, no name, no phone. The screen then re-reads through its own Edge Function, exactly as it would on a pull-to-refresh, so the rule that clients never read the database holds. Because events carry nothing, every screen also keeps a slow timed read as a fallback: when the socket drops, the flag is off or an event is lost, the screen is simply a little slower, never wrong.

There are four kinds of topic. `user:<auth user id>` is one guest's private topic, `place:<place id>` is one place's private topic for its team, `feed:all` is the one shared topic of the Social feed, and `bill:<channel_key>` is one public topic per Pay Bill bill, shared by the guest's QR screen and the waiter's page. Edge Functions publish on the guest and place topics; the database publishes the money, notification, feed and bill events itself, from triggers, inside the writer's transaction. Two feature flags switch it: `bill_realtime` (on) for the bill topics, and `realtime` (off) for everything else.

## Topics

- [How Realtime works](overview.md)
- [Events and who hears them](topics.md)
- [The phone's client](phone-client.md)
- [The bill topic](bill-topic.md)
