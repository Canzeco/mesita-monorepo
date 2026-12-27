# Mesita Stories

**State: superseded (Pato, 2026-12-23), not built.** A checked Story now gives a visit a second stamp on the place's Rewards card (2026-12-26), never credits: [the Story stamp](../rewards/story-stamp.md). The credits for a Story this page describes are the older idea and are not the plan. The page stays for what the earlier versions, built, tested and removed in November 2026, teach a build. Nothing runs today.

"Why it waits", "When to bring it back" and "Steps to bring it back" below describe that older plan for credits. They are history, not steps to follow; what a build of the stamp needs is on the Story stamp's page.

## What it is

A guest eats at a place, pays the bill, and posts an Instagram story that tags the place and @mesita. Mesita sees the story by itself and gives the guest credits to spend at that same place.

The place gets a real post from a real customer, seen by that person's friends, and pays for it with food instead of cash. The guest gets money off the next visit. Mesita gets its name on the story.

## How it would work

### The guest

1. **Links Instagram once.** They send a message to @mesita from their own account. That proves the account is theirs, and lets Mesita read the username and the follower count.
2. **Must qualify.** The account is public and has at least 150 followers. The 150 is one floor for everyone, and Mesita can change it.
3. **Pays a bill** at the place, above the minimum ticket of $200.
4. **Posts a story** that tags both the place and @mesita.
5. **Waits a few hours.** If the story is still up, the credits arrive.

### Mesita

1. Instagram tells Mesita's own professional account that a story mentioned it (the *story mention* webhook).
2. Mesita matches the sender to the guest who linked that account.
3. It takes that guest's most recent paid bill to know which place the story is about.
4. After a few hours it looks again. If the story is still there, it grants the reward.

### The place

It sets how much a story is worth, $50 unless it changes it. It never connects its own Instagram. If Instagram's message does not arrive, the waiter can mark the story as seen, as a fallback.

## The rules

| Rule | Value |
| --- | --- |
| Reward | Credits, a fixed amount, valid only at that place |
| Amount | $50 by default; the place can change it |
| Minimum bill | $200 |
| Followers | 150 or more, on a public account |
| Limit | One rewarded story for each paid bill |
| Wait | A few hours; the story must still be up |

The first design gave a higher amount, such as $100, to VIP guests. **VIP is gone for good, so there is one amount for everyone.**

The plan writes its amounts with "$". They are taken here as Mexican pesos, the currency of the first places. A place in dollars needs its own amounts.

## What exists today

- **The handle.** A guest can type their Instagram username, and other guests see it in Social. Nobody checks it ([Instagram on the account](../consumers/instagram.md)).
- **Proving it by message: built, switched off.** The guest gets a code, sends it to @mesita, and the account reads Verified. It needs the flag `instagram_verification` and four Meta secrets. The webhook is `webhook-instagram-message`; the logic is `_shared/social/instagram-dm-proof.ts`. It reads the username only, not the followers.
- **Story mentions: received and ignored.** If Meta sends one, the same webhook answers yes and does nothing.
- **Credits at one place.** The ledger that would hold the reward is live ([Credits](../credits/README.md)).
- **No Stories screen, table or function.** "Story" and "Story Reward" are banned words on a screen until this returns ([Banned words](../vocabulary/banned.md)). The website leaves Stories out on purpose, until a reward is really paid.

## What was built before, and what it teaches

The code is kept under the git tags `stories-final` and `stories-final-2`, and its database in the migrations from November 2026.

1. **The Story voucher.** The guest bought a voucher, posted, and a bonus came 3 hours later. At first a waiter approved each story on their phone. Then a bot did it: an AI model read the picture of the story to see which place was tagged, because Instagram only tells Mesita about @mesita. Videos were refused, with the request to post a photo.
2. **The Story reward** (`20261123060000_story_reward.sql`). No purchase. The place paid MX$20 or MX$50, or switched it off. The credits came 3 hours after the check, later 10 hours. One reward per guest, per place, every 7 days. It asked for a public account with more than 1,000 followers.
3. **Removed** on 2026-11-23, with every screen, table and function.

What to take from it:

- **Finding the place was the hard part.** The present design avoids it by using the guest's last paid bill. The AI check is then optional.
- **A test version is needed.** The old build had an emulator that made fake mentions, so it could be tested with no real story.
- **The reward needs its own kind of ledger entry.** The old one was dropped.

## What is missing

- Reading the follower count and whether the account is public. Today's proof reads neither.
- The table of mentions, the matching to a bill, the second look, and the reward.
- A page for the place to set or switch off the amount, and the guest's screens.
- The waiter's checkmark.
- Meta's approval for the messages and story mentions permission on Mesita's Instagram app.

## Why it waits

It is out of the MVP (Pato, 2026-12-17). It rewards a guest for a paid bill, so there must first be places taking bills on Mesita. It also depends on Meta, which approves the access and can change the rules.

## When to bring it back

When guests pay bills on Mesita every day at some places, and those places ask for more people to see them. **Suggestion:** try it with a few places first and compare what the stories cost them with the visits that follow.

## Steps to bring it back

1. Answer the open questions below.
2. Turn on the Instagram proof: the Meta secrets, then a migration for `instagram_verification`.
3. Get Meta's approval, and confirm in a test that a story mention reaches the webhook.
4. Build the mention, the match to a paid bill, the second look and the ledger entry. Read the two tags first.
5. Build the place's setting, the guest's screens and the waiter's fallback.
6. Take the words off the banned list, and put Stories in the website's list of solutions.

## Open questions

- How many hours must a story stay up? The old builds used 3, then 10.
- How soon after paying must the guest post? A story with no time limit could be matched to the wrong bill.
- What happens when a guest paid at two places the same day, and tags the first one?
- Does the story also have to show the place's tag, or is the paid bill enough? Reading the tag needs the AI check.
- Does a bill paid in cash count, or only one Mesita can prove was paid?
- Are guests told to say the post was rewarded? Advertising rules may ask for it. This is for the lawyer.

## Where the detail lives

[Instagram on the account](../consumers/instagram.md) · [Credits](../credits/README.md) · [Pay bill](../pay-bill/README.md) · [Loyalty cards](loyalty-cards.md), which since 2026-12-22 start with visits and no longer count a Story.
