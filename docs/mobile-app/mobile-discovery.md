# Mobile Discovery

How Mesita on the web and Mesita on the phone share the work, and where Discovery is in the app. In one line: **people discover places on the web and prepay in the app.** Discovery is still in the app, in full, behind one button in Me.

## What each one is for

| | mesita.ai, the web | Mesita, the phone app |
| --- | --- | --- |
| For | Finding a place, reading about it, adding one | Holding credits, buying more, paying the bill |
| Who | Anyone with a browser | A person with an account |
| Sign-in | None, ever | Always; signed out it shows only sign-in |
| Places it shows | Every Mesita place, on a map | First the person's own places; every place inside Me › Discovery |
| Money | Only the price of adding a place, and Premier | Credits, bills, gifts and bids |

Both talk to the same backend, so a place, its photos and its hours are the same on both. Nobody signs in on mesita.ai; an owner signs in at business.mesita.ai, which is another site.

## The web

The menu has three items at every width ([the frame](../guest-web/frame.md)):

- **Mesita** (`/mesita`) says what Mesita is, in five sections: the hero, For Consumers, For Businesses, For Investors with its two theses, and twenty questions with their answers ([the page](../guest-web/app-and-business.md)).
- **Discover** (`/discover`, where `/` goes) is the map, the search and the places in one screen ([Discover](../guest-web/discover.md)). Tapping a place opens its page, `/place/<name>`.
- **Add** (`/add`) adds a place Mesita does not have yet, paid by card with no account ([Add a place on the web](../guest-web/add-a-place.md)).

Liking, reserving and buying credits need the app, so those buttons explain that and offer it.

## The app

A dark bar with four tabs. No tab shows a place the person has nothing to do with.

| Tab | What it does |
| --- | --- |
| **Wallet** | The person's cards, one for each of their places, with the credits in each. A tap opens a card: Buy Credits, Pay Bill, Gift Credits and that place's tickets. Scan QR adds a place |
| **Buy** | Buy Credits at one of their places, with the bonus |
| **Pay** | Pay Bill at one of their places: the QR the waiter scans. A bill already open is on top |
| **Me** | The profile, **Discovery**, reservations, tickets, liked places, notifications and settings |

A place becomes theirs when they scan its QR, buy or receive credits there, pay a bill there, or have a reservation or a bid under way ([a guest's own places](../functions/my-places.md)). With none yet, Wallet, Buy and Pay each show one thing: **Scan QR**.

A live bid shows on Buy and on Pay, above the list. How the money screens work is [The money screens](buy-and-pay-screens.md).

## Discovery, inside Me

Me has one wide **Discovery** button, over its nine cells, with "Home · Search" under the name. It opens a page with two tabs on top:

- **Home**: the list of places, Places and Social, the families and the location.
- **Search**: the map, the search bar and the places on it.

They are the app's own Home and Search, unchanged ([how they work](home-search-cards.md)). From a card a person opens the place, reserves, likes, shares, buys credits or bids. **Back** returns to Me, and the bottom bar stays with Me lit.

**It is the only door inside the app.** Wallet, Buy and Pay have no link to Discovery, and a place's card in the Wallet has no View place. Two things lead to a place's page without it: a ticket or a reservation that names the place, and a link from outside.

**Why it is hidden and not removed.** Pato, 2026-12-28 (MESITA-8122): "Don't remove discovery from app. Simply hide it. The only way to enter there is inside Me", and the button "must have Home and Search". A person who opens the app is usually about to pay or to buy, so the bar holds those. Looking for a new place starts on the web, where a link opens with no install and no account.

## From the web to the app

1. A person finds a place on mesita.ai/discover, or opens a link a friend sent.
2. A button that needs the app (Reserve, Like, Buy Bonus) says so and shows the stores and a QR.
3. That QR, and every Get the app, is **mesita.ai/consumer-app**. It never changes. On a phone it goes to that phone's store once the app's store address is set; until then, and on a computer, it opens For Consumers on the Mesita page.
4. They install, sign in, and add the place: its QR at the table, or the link again.

**A link when the app is installed.** On Android a link to a place, a gift, a ticket or Referrals opens the app; on an iPhone it opens the web for now ([Routing](routing.md#incoming-links)). In the app a link opens its real screen:

| The link or notice | Opens | Back goes to |
| --- | --- | --- |
| A place | The place's page | The Wallet, or the page they were on |
| A reservation, a bid, a gift, a ticket | That screen | The same |
| Search, or a list on Home | Me › Discovery, on that tab | Me |
| An old Buy Credits or Pay Bill list | The Buy or the Pay tab | It is a tab |

The web cannot tell the app which place a person was reading before they installed, so after installing they open the link again.

## Bringing Discovery back to the bar

One switch, `discoveryInBar` in `apps/mobile/shared/src/lib/app-features.ts`. Set it to `true` for Mesita and these return together:

- the bar Home · Search · Pay · Me, in white;
- Home at `/`, and the earlier Pay tab with its two tiles and the cards under them;
- the Buy Credits, Pay Bill and Gift Credits lists of every place, with their search;
- View place on a card, and Find a place on Reservations with none.

The button in Me goes away, since the bar has both. It is a JavaScript change, so it can reach phones as an update with no store review ([Environments, builds, release](environments-builds-release.md)). Another switch, `discovery`, says whether an app has Discovery at all: it stays on for Mesita and off for Mesita Mini.

## What is changing around it

- **Mesita Mini is to be retired** (MESITA-8124). Its four tabs are Mesita's now, so one app does both jobs. Until then Mini is still in the repo, and has no Discovery ([Mesita Mini](mesita-mini.md)).
- **The Business web app is to be retired** (MESITA-8125). Until then an owner works at business.mesita.ai, and Me › Business opens it ([The phone apps](two-apps.md)).
