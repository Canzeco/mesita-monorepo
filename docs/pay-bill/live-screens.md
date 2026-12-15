# Live screens and silence

While a bill is live, two screens watch it: the guest's QR screen on the phone and the waiter's page. Both read the bill every 5 seconds and listen on the bill's Realtime topic for changes. Each read doubles as that side's heartbeat. The waiter is watched only until the bill is sent, the guest only while choosing how to pay: if that side stops reading, the server ends the bill after a grace, as "Waiter disconnected" or "Guest disconnected". A phone that is merely locked gets extra time first. Everywhere else only the 10-minute clock ends it. Only the server ends a bill; the screens only warn.

## Silent sides

A side is **silent** when it has not been seen for its grace while it is its turn. The turns:

| The bill | Who is watched |
| --- | --- |
| Open, or sent back as a wrong amount | the waiter |
| Sent | the guest |
| The guest tapped I paid | nobody: a waiter may be anywhere in the room |
| Charging or paid | nobody |

The graces default to 15 s for the waiter and 30 s for the guest (`GONE_SECONDS`, `GUEST_GONE_SECONDS` in `_shared/wallet/money-config.ts`) and are live tunables, the Pay Bill graces in the admin console ([Admin › money and notifications](../admins/money-and-notifications.md)); a saved value beats the default.

- Each side's reads stamp its seen time (`guest_seen_at`, `waiter_seen_at`) through `pay_bill_seen`, at most once every 5 s (`SEEN_STAMP_SECONDS`). Both screens read every 5 s, so one missed read ends nothing. No grace can be saved below 15 s (`GRACE_FLOOR_SECONDS`: the 5 s stamp plus two 5 s reads).
- A side is gone once its silence reaches the grace: the same rule in `pay_bill_seen`, in the sweep and in `otherQuiet`.
- The other side's read ends a silent side at once (within its 5 s read). With no reader, the bills sweep ends it within about a second of its stated time ([How a bill is paid](pay-is-waiter-led.md)). The reason is `guest_disconnected` or `waiter_disconnected`.

**A locked phone does not end a checkout.** The screens read only while on screen. When one leaves the screen with a live bill (the phone locks, the guest opens another app), it sends one **away** read: `{ away: true }` to `service-bill-get` from the waiter's `/bill/<id>` and `/pay/<token>` (a keepalive fetch), or `consumer-pay-code-get` with the bill's id from the phone (`awayPayBill` in `apps/mobile/shared/src/features/pay/api.ts`, fire-and-forget, when the app leaves the foreground). `pay_bill_away` stamps that side seen and sets its `guest_away_until` or `waiter_away_until` to now plus 45 s (`AWAY_SECONDS`; more than 600 is refused). A side's silence counts from the latest of its last read, the bill's last change and its away time, so a locked side has 45 s plus its grace: a waiter's phone locked while typing ends the ticket 60 s after the lock, a guest's 75 s after. **A guest paying at the table** is excused for the whole ticket: from Cash pay the phone sends its away read with `at_table: true`, good for 10 minutes, as the page opens and again whenever it leaves the screen, because a guest counting cash puts the phone down. A waiter who locks for 20 s comes back to a live checkout. A phone that dies without an away read has only its grace. The allowance runs out by itself, and an away read ends nothing.

## The bill topic

Both screens listen on the bill's public Broadcast topic while the flag `bill_realtime` is on (it is). The topic, its secret name and what the database announces are [Realtime › the bill topic](../realtime/bill-topic.md). Here is what each screen does with it:

- **The guest.** When `consumer-pay-code-get` answers `bill.topic`, `features/pay/screens/code-screen.tsx` joins it through `useLiveBill` (`apps/mobile/shared/src/lib/realtime/use-live-bill.ts`), on the app's one Supabase client and only while the app is in front. Every `{ version }` or rejoin re-reads through `consumer-pay-code-get`.
- **The waiter.** The page joins the same topic when `service-bill-get` answers it (`apps/web-service/src/lib/bill-live.ts`, a Supabase client with the publishable key from `realtimeClient()` in `visit-api.ts`), and re-reads on every `{ version }`.
- **The typed digits.** The waiter's keypad goes to the guest as `typing` events (`{ bill_cents, tip_cents, step }`, at most 10 a second, the newest kept, resent when the guest rejoins; the page sends a zero keypad on join, so the guest's phone leaves the QR). They travel nowhere else: there is no typing door, and the poll's `typing` field is always null. They are a preview shown only while the bill is open, never the bill.
- **Presence.** Keys `waiter` and `guest`, each tracking `{ side }`.

With no topic, or when the join fails or the socket closes, each screen keeps its timed read with nothing on screen, and the guest sees the bill once it is sent. Rolling back is a migration that sets `bill_realtime` false.

## What the screens show

- **Amber "Reconnecting…".** On the phone it shows when the server answers `other_quiet`, when the phone's own reads fail, or when the waiter's presence has been gone for 1 s. The waiter's `/bill/<id>`, joined to the topic, shows the same amber line (`ReconnectingLine` in `TicketClock.tsx`) when the guest's presence has been gone for 1 s, when the server says the guest's phone is quiet, or when its own reads fail, with the server's countdown (`other_quiet.closes_in_s`) when it gives one. Off the topic it says the checkout may close after two failed reads, and shows the server's quiet answer as a warning with its countdown. On `/pay/<token>` (the keypad) the amber line shows only when the guest's presence has been gone for 1 s. None of them ends anything.
- **Red "Checkout ended".** A cancelled or expired bill says so in a red box: why (`endedSentence` in `apps/mobile/shared/src/features/pay/visit.ts`, from the stored `cancel_reason`), that Mesita charged nothing and the credits are back, then Show a new QR and Back to Pay. When the clock ended a bill that may have been paid at the table, the box adds "Already paid at the table? Show your waiter this screen." Show a new QR drops the ended bill first, so its read never comes back. The phone's read carries `topic` and `cancel_reason`. The waiter's version is in [The waiter's key and cancel](the-waiters-side.md).

## How often each screen reads

| Screen | When | Every |
| --- | --- | --- |
| Phone | a live bill, joined to the topic or not | 5 s (`BILL_READ_MS`) |
| Phone | the QR waiting for its scan, or an ended ticket waiting for the next scan | 3 s; an ended one 15 s after a minute (`idleReadEvery`) |
| Phone | a paid bill | never: Paid is final |
| Phone | the ticket's clock has reached 0, until the server answers | 1 s |
| Waiter's page | a live bill | 5 s (`LISTEN_READ_MS`) |

The waiter's page redraws its clock on short timers that read nothing. The 5 s reads are the heartbeats, so they must stay under the grace floor; `config-section-money.test.ts` fails if a read interval or the stamp throttle moves without the floor. pgTAP: `pay_bill_quiet_grace.test.sql`, `pay_bill_away_allowance.test.sql`.
