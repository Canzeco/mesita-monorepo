# The bill topic

Each Pay Bill bill has one public Realtime topic, `bill:<channel_key>`, shared by the guest's QR screen on the phone and the waiter's page (`apps/web-service`). The database announces every change of the bill as `{ version }`; both screens re-read through their own door. The waiter's page also sends the digits it is typing over the same topic, so the guest sees the amount appear as it is typed. It is on today, behind the `bill_realtime` flag. How a bill flows is in [Pay bill](../pay-bill/README.md).

## Why public, and what keeps it private

The waiter's page has no Supabase session, so the topic cannot be private. Its name is the secret instead: `pay_bills.channel_key` is 32 hex characters (128 random bits), set by the column default for every bill. It is never in `BILL_COLUMNS`, so no list or Monitor read returns it, and the topic names no id of ours. Only two doors hand it out, and only while the bill is live: `consumer-pay-code-get` (through `readGuestPayCode`) and `service-bill-get`. Both answer `bill.topic` from `liveBillTopic(admin, bill, now)` in `_shared/bills/pay-bill.ts`: the topic while the bill runs and the flag is on, else `null`, also when reading the key fails. A screen given `null` keeps its timed read. `billTopic(key)` in `_shared/core/realtime.ts` builds the name and answers null for anything that is not a key.

## Who sends what

| Event | Sent by | Payload | Meaning |
| --- | --- | --- | --- |
| `change` | the database | `{ version }` | the bill changed; re-read |
| `typing` | the waiter's page | `{ bill_cents, tip_cents, step }` | the digits being typed, a preview only |
| presence | both sides | `{ side: "guest" }` or `{ side: "waiter" }` | who is on the topic |

**The database's event.** Migration `20270126092600_bill_realtime_topic.sql` adds two deferred constraint triggers on `pay_bills`, `pay_bills_realtime_insert` and `pay_bills_realtime_update`. At commit they run `internal.pay_bills_announce`, which sends one `{ version }` per bill per transaction, with the bill as it stands at commit, through `internal.realtime_bill_send` (`realtime.send` with `private = false`). A rolled-back write announces nothing, a failed send never fails the bill write, and client roles can neither read the key nor call the sender. It sends only while `internal.bill_realtime_on()` is true.

**The waiter's digits.** The `typing` event is the only path the typed digits take; there is no stored draft, so a read's `typing` is always null. The waiter's page sends at most 10 a second (`TYPING_EVERY_MS`), keeping the newest, and resends when the guest rejoins. A forged `typing` event can change the digits on the guest's screen until the real bill arrives, never an amount charged.

## The waiter's page

`apps/web-service/src/lib/bill-live.ts`, used by `/bill/<id>` and `/pay/<token>`, joins the topic when `service-bill-get` answers it, with the publishable key through `realtimeClient()` (`src/lib/visit-api.ts`).

- It re-reads `service-bill-get` on every `{ version }`, plus one read every 5 seconds (`LISTEN_READ_MS`), its heartbeat.
- It tracks presence under key `waiter` and sends the typed digits as `typing`.
- It shows an amber "Reconnecting…" when the guest's presence has been gone for 1 second (`AWAY_AFTER_MS`). Presence never ends anything.
- A channel the server closes is reopened with backoff, 1 second doubling to 30.
- With no topic or a failed join it keeps the 5-second read. There is no faster loop on either side.

## The guest's QR screen

`useLiveBill` (`apps/mobile/shared/src/lib/realtime/use-live-bill.ts`, `bill-channel.ts`) joins the topic on the app's one socket, beside the guest's own channel, only while the app is in front.

- It re-reads on every `{ version }` and every rejoin.
- It tracks presence under key `guest` and shows the waiter's `typing` as the Bill step's live digits. "Show my QR" over the live digits lasts until the next change (new digits or a new bill version).
- It shows "Reconnecting…" when the waiter's presence has been gone for 1 second. A channel the app closed is never joined again.
- The code screen (`features/pay/screens/code-screen.tsx`) reads a live bill every 5 seconds (`BILL_READ_MS`) whether or not the topic is joined, as the guest's heartbeat, and reads the QR before a scan and an ended ticket every 3 seconds (an ended one every 15 after a minute).
- A guest whose join failed sees the QR and "waiting for your waiter" while the waiter types, and the bill at the next read once it is sent.
- An ended ticket stays followed, because `consumer-pay-code-get` returns an ended bill only to a read that names it.

## The flag off

With `bill_realtime` off, the database sends nothing and both doors answer `topic: null`. Both screens run on their 5-second read alone, and the guest no longer sees the digits as they are typed. Turning it off is a migration on `app_config.feature_flags`.

## A trap for migration and test writers

The triggers are deferred, so every watched `pay_bills` write queues an event, even with the flag off. Code that writes `pay_bills` and then TRUNCATEs or ALTERs it in the same transaction must first run `set constraints all immediate`, or Postgres refuses with "pending trigger events". The pgTAP `admin_reset_guards` test does this.

## Before relying on it

Confirm the production Realtime settings allow public channels. pgTAP: `bill_realtime_topic`.
