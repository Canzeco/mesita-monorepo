# Every ticket is a list of steps; the Story ticket has five (MESITA-4747, 2026-11-23) — history: the Story ticket is gone since MESITA-4766 (top section)

**This wins over every older line on this page about a ticket's steps, Story rows opening nothing, and the /me/tickets/stories/\<id> redirect.** Pato: "Vouchers: 1. Pay 2. Wait 3 hours 3. Get Bonus. Visit: 1. Pay 2. Wait 1 hour 3. Get Back. Story: 1. Post & Tag 2. Bot Checks 3. Wait 10 hours 4. Bot Rechecks 5. Get Reward … emulators around its events is okay, but the structure of the ticket must already be built and functional."

- **One step list** (VoucherSteps): done steps ticked green, the current one lit in ink, later ones muted, a failed one a grey ✕ with its reason. Wait steps count down to the real time ("ready in X h Y min").
- **Voucher** (Me › Tickets › a voucher): Pay · Wait 3 hours · Get Bonus. Get Bonus shows only the bonus (+\$X); the "Your credit" box keeps the total.
- **Visit** (a paid bill that earned cashback): Pay · Wait 1 hour · Get Back, from consumer-bill-get's new back field (amount, when it lands, pending or not). The countdown is read when the page opens.
- **Story** (/me/tickets/stories/\<id>, opened from each Stories row): photo with the Instagram badge, "Instagram Story", Pending · Rejected · Credited, then Post & Tag · Bot Checks · Wait 10 hours · Bot Rechecks · Get Reward, then "Post another story" (the place's Post tab) and "Open the place".
  - checking → Bot Checks current ("Checking your tag"); verified → Wait current with the countdown to recheck_at, the reward on Get Reward; recheck due → Bot Rechecks current; rewarded → all done, +\$X green; rejected → stops at Bot Checks, or at Bot Rechecks for removed / any rejection after recheck_at, with the same plain reason the Post tab uses.
  - While checking or waiting it reloads every 30 s and on return. A missing story (404/400) shows "This story isn't here" with Back to Stories.
  - Data (retired with Stories): consumer-web-list-stories with { story_id } returns { id, place, state, posted_at, checked_at, recheck_at, decided_at, reward_cents, credit_cents, currency, reason, failed_at, simulated }, scoped to the guest and the money mode.
- **Emulator:** the place's Post tab Simulate button (test mode) runs the real flow: checked at once, rechecked about 2 minutes later by the 10-minute cron, then paid. A simulated story says "Test story: the bot's wait is 2 minutes"; the step title stays "Wait 10 hours".
- /me/tickets/stories is its own page (the Tickets page on Stories), so Back from a story lands there.
