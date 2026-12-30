# Design canvases and whiteboards

What Pato looks at before it is built is drawn in Claude, on one of two surfaces. A **Design canvas** holds one board for each alternative of a screen, side by side. A **whiteboard** holds thinking in boxes and arrows, and he draws on it himself. Both are text underneath, so the repo keeps them, in `designs/<name>/`, one folder a design, with their history. Nothing lives only in Claude (Rules §0 keeps Claude Artifacts off the blackboard). This page is the same knowledge in words, so a design is still understood if its files stop opening.

## What a folder holds

A canvas:

- `canvas.json`: the list of boards, where each sits on the canvas, its size and title, their order, and the notes pinned beside them.
- `<Board>.dc.html`: one board. It is a whole page in HTML, its styles written inline in the design system's values ([The design system](design-system.md)). There is no build step.

A whiteboard:

- `board.json`: the whole board in one file. `board` holds its title, stacking order and pages; `elements` holds every block, text, arrow, table and wireframe, one a line, so a change reads as a diff.

A folder holds no markdown. What a design shows is written here.

## Working on a canvas

The repo's copy is the source; the canvas in Claude is a view of it that an agent publishes again after a change.

- **Look.** Open a board's `.dc.html` in any browser. It asks for two things the repo does not hold, `support.js` (the canvas's own code) and `ds/mesita/` (the design system's tokens and fonts as Claude serves them); without them the board still draws, in the computer's own fonts. A headless browser's screenshot of the file gives a picture of it.
- **Change.** Edit the board's HTML. A new alternative is a new file and its entry in `canvas.json`, under `boards` and in `order`.
- **Show Pato.** Publish the folder's files to the design's Claude artifact, each as `project/<file>`, changing only the files named. The artifact keeps its own copy of the design system; it is never sent from here.
- **Build.** When Pato picks a board, the app is built from it under its own issue, and that page's Doc names the board.

## Working on a whiteboard

Here it is the other way round: the board in Claude is the live one, because people draw on it, and `board.json` is a snapshot of it. The repo gives it history and a copy to put back.

- **Take a snapshot.** A whiteboard has no files. Claude keeps it as records in the artifact's own store: `board/meta`, `board/pages`, and one record for each element in `elements`. Read both collections, keep each record's data under its id, elements in the order of their numbers, and write the file again with the day in `savedAt`.
- **Put it back.** Write a lost or damaged element back under its own id, one record at a time. Never clear or rebuild a board from the file: someone may be drawing on it, and what the file leaves out would be lost.
- **Look.** Only Claude draws a whiteboard. In the repo it is text to search and to diff. A drawing that must be readable on GitHub is a Mermaid file in [Diagrams](../diagrams/README.md).
- **`leftOut`** names the sections a snapshot does not hold, and why. A gap there is never a deletion.

## What is public

The repo is public, so a design saved here is public too. A design that shows anything private is not saved, and neither is a section that names a company Mesita has no agreement with.

## The designs

### `business-header-actions`, a canvas

The buttons at the top right of a Mesita Business page ([The page header](../business-app/page-header.md)), drawn on 2026-12-23 because they did not line up with the sub-page bar under them. Five boards.

- **A, built in MESITA-7763:** `Main.dc.html` (Activity), `AProfile.dc.html` (Profile) and `APhone.dc.html` (a phone). The buttons stay top right and take the bar's grey, its chip's height and its corner; the bar runs the full width, so both end on one line. On a phone they share one row.
- **B, not picked:** `BActivity.dc.html` and `BProfile.dc.html`. The buttons sit at the end of the bar's own row. Activity's eight sub-pages get tight there and would scroll on a small laptop.

### `mesita-page`, a canvas

[The Mesita page](../guest-web/app-and-business.md), 2026-12-29 (MESITA-8127). Built: `PhonePage.dc.html` and `Desktop.dc.html`. Earlier first screens: `Main.dc.html` (white) and `Photo.dc.html` (the title on the photo, not picked).

### `apps-three-products`, a canvas

[The Mesita page](../guest-web/app-and-business.md) as three products, drawn on 2026-12-29 (MESITA-8144) from the list Pato typed. A proposal: the live page is not built from it yet. Two boards, `Main.dc.html` (a computer) and `Phone.dc.html` (a phone). The menu's first tab says Apps. The first line is the description line of Thesis 9.0, "Mesita is the global discovery and prepayment platform for visiting restaurants, cafes, and bars." Then one section a product, each with its name, what it does as grey capsules, its buttons and its screen:

- **Mesita App:** Prepayments. App Store and Google Play, over the phone's wallet.
- **Mesita Website:** Discovery, Prepayments, Reservations. Open the website, over a browser window whose picture is still an empty slot.
- **Mesita Business Website:** Discovery, Prepayments, Capital. Open the portal and Get in Touch, over the portal's Activity page.

Investors follows unchanged; the questions are not drawn.

### `three-pages`

[The app and investor pages](../guest-web/app-and-business.md), approved 2026-12-28 (MESITA-8114).

### `investors`, a canvas

[For Investors](../guest-web/investors.md) before MESITA-8114. Nine boards, each 1440 wide.

- **`Thesis.dc.html`**, "Before · Thesis first, Resale first": the page as it was until MESITA-7681 (built in MESITA-7670). On top, the eyebrow Our thesis, the line "Empty tables become liquidity and customers." and the link Read the full thesis. Under it two halves. Left, the dark card How Mesita earns: Mesita Resale first, with a Not built yet capsule, then 5% Every sale, US$20 Add a place and US$200 Premier. Right, "We will soon raise our seed round.", one line of who we are, the form (name, email, fund, notes) and the pink Get in touch.
- **`Sharper.dc.html`**, "Live · Seven sections, sharper" (board H): live until MESITA-8104. Board G's sections, copy and grounds, laid out so no two neighbours look alike.
- **`Seven.dc.html`**, "Before · Seven sections, in colour" (board G): the live page from MESITA-7794 until MESITA-7797; Pato drew it with an agent on 2026-12-25 and asked for a cleaner design, one ground a section and a page that sells. A dark hero with a photo of a full restaurant (`img/full.webp`), then the thesis on white, restaurants on soft pink, consumers on grey, the mission on wine, revenue on light pink and the contact form on Mesita pink. No capsule says what is not built or not charged.
- **`Modular.dc.html`**, "Before · Modular, precise words" (board F): the live page from MESITA-7681 until MESITA-7794; drawn as a proposal in MESITA-7679. Top to bottom: the pink band with "We will soon raise our seed round.", one line of who we are and the form beside it, its button ink (MESITA-7693; the pink was a box at the foot until MESITA-7692). A grey band with a photo (`img/place.webp`, the page's own photo of empty tables) beside the thesis line, "Empty tables become liquidity and customers.", what happens, two paragraphs on fixed costs and Read the thesis. Three cards, Global Discovery, Prepaid Discounts and Reservations Agent. A grey band, "Four steps, live today": the place sells vouchers, a guest pays ahead, the place is paid, the guest eats. Last, the dark card How Mesita earns, Resale first with Not built yet, the 5% with Not charged yet, then US$20 and US$200.
- **Five alternatives Pato turned down**, kept to compare, never as copy: `Main.dc.html` (A), `Dark.dc.html` (B), `Picture.dc.html` (C), `Letter.dc.html` (D) and `TwoSides.dc.html` (E). Each explains on the page what belongs in the thesis.

### `money-map`, a canvas

One board, `MoneyMap.dc.html`, 1400 wide: who holds which Stripe account and every way money moves. Pato drew it on 2026-12-22 inside the Business canvas, which is not saved here, and asked for it in the repo in another format: the version to read and to keep current is [Diagrams › Money](../diagrams/money.md), in tables and two Mermaid drawings.

- **Top, Who holds what in Stripe.** Six cards: Mesita (the US platform account), each place (its own connected account, the seller), the guest and the referrer (no Stripe account), and two that do not exist, Mesita's Mexican company and a card issuer.
- **Middle, What moves where.** Twelve rows: what, who pays whom, how it moves, the seller, what Mesita keeps and a state. Rows 1 to 7 are today; rows 8 to 12 are a proposal nothing in the code implements: Mesita buys meals in advance from a place, two open routes to turn that credit into money, and a card for the owner.
- **Bottom.** When something goes wrong, three questions for Stripe and three for a Mexican tax advisor.

The saved board is the canvas's own, as corrected there against the code (MESITA-7710, MESITA-7714): the referral row reads Built, off, and its payout waits on Stripe approving global payouts; row 6 has no Pro or Max; a place can be in Mexico, the US or Canada; Mesita has no balance set up for payouts. Two things differ from the canvas: the subtitle says rows 8 to 12 are the proposal, and the issuer's company name is left out ([What is public](#what-is-public)). The diagram adds two rows the board lacks, both built and off: a guest's Refund and the debt of an ended Merchant account.

### `prepaid-credit`, a whiteboard

Pato's working board on how prepaid credit works and where it could go; its title on the board is "How vouchers work". A snapshot of 2026-12-22: 265 elements on two pages. Most of it is proposal and open question, not the product. How Mesita works today is in [Credits](../credits/README.md), [Balance limit](../credit-lines/README.md), [Bids](../bids/README.md) and [Closure](../closure/README.md).

Page one, top to bottom:

- **How vouchers work.** Five steps from picking a voucher to spending it, the money of one Big voucher as a table (guest, place, Mesita), the rules, and what happens when a payment fails, is refunded or disputed.
- **Four doors for prepaid credit.** Credit reaches a guest straight from the place (a voucher the place offers, a bid the guest names) or through Mesita, which pays the place ahead and resells.
- **One model: every door is a prepayment.** Never cashback, one credit whoever sold it, one limit. Three open questions: whose credit sells first, at whose price, and whose money pays the place ahead.
- **One Credits page per place.** A phone wireframe that sells the place's vouchers, Mesita's vouchers and one bid row above one Pay button. Not built.
- **The owner's card, inside Mesita Business.** Three wireframes: get the card, the card's home, its activity. What the owner spends becomes food the place owes, and guests who eat it refill the card. Not built; every amount is a blank.
- **The structure: from the place to the card.** A person signs; a Merchant account joins one person and one place; the place holds a Stripe account, a balance limit (what it may owe guests) and an advance limit (what it may owe Mesita). The team never touches money.
- **Thesis spine.** The problem (empty tables), discovery, prepayment, three ways to prepay, who gains, and agents as the direction. It carries the earlier line, "cash and customers".

Page two, Life cycles:

- **The place and what it holds.** What a place holds, the place's life cycle, the Merchant account's life cycle, eight questions the Docs did not answer, and a proposal for ending a Merchant account apart from the place.
- **Capacity: a box inside the Merchant account.** Two capacities: what a place may owe guests, built as the balance limit, and what it may owe Mesita, proposed.
- **Proposed: one word for each state, by box.** A table of every state by box (Place, Profile, Team, Premier, Commerce with its capacity, Card), its kind (life cycle, switch or fact), its values, today's words and where it is stored; how the States display would read; the words retired; and what was not verified. Business › Admin › States says these words since MESITA-7691 ([Place states](../places/place-states.md#states-by-box)); the admin console does not yet.

Left out of the snapshot: the two sections on the card's outside partners.

## The phone apps

`designs/mini-wallet/`: [the wallet canvas](mini-canvas.md). `designs/pay-page/`: [Mesita's Pay page](../pay-bill/mobile-pay-tab.md#its-canvas).

## What stays out

- **The design system.** Its source is `assets/design-system/`, and its canvas in Claude is built from that.
