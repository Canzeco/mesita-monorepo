# Design canvases

A design Pato looks at before it is built is drawn on a Claude Design canvas: one board for each alternative, side by side. A canvas is plain text, so the repo keeps it, in `designs/<name>/`, one folder a design. The repo's copy is the source and has the history; the canvas in Claude is a view of it that an agent publishes again after a change. Nothing lives only in Claude (Rules §0 keeps Claude Artifacts off the blackboard). This page is the same knowledge in words, so a design is still understood if its files stop opening.

## What a folder holds

- `canvas.json`: the list of boards, where each sits on the canvas, its size and title, their order, and the notes pinned beside them.
- `<Board>.dc.html`: one board. It is a whole page in HTML, its styles written inline in the design system's values ([The design system](design-system.md)). There is no build step.

A folder holds no markdown. What a design shows is written here.

## Working on one

- **Look.** Open a board's `.dc.html` in any browser. It asks for two things the repo does not hold, `support.js` (the canvas's own code) and `ds/mesita/` (the design system's tokens and fonts as Claude serves them); without them the board still draws, in the computer's own fonts. A headless browser's screenshot of the file gives a picture of it.
- **Change.** Edit the board's HTML. A new alternative is a new file and its entry in `canvas.json`, under `boards` and in `order`.
- **Show Pato.** Publish the folder's files to the design's Claude artifact, each as `project/<file>`, changing only the files named. The artifact keeps its own copy of the design system; it is never sent from here.
- **Build.** When Pato picks a board, the app is built from it under its own issue, and that page's Doc names the board.

The repo is public, so a canvas saved here is public too. A design that shows anything private is not saved.

## The designs

### `investors`

The For Investors page, [mesita.ai/investors](https://mesita.ai/investors) ([For Investors](../guest-web/investors.md)). Six boards, each 1440 wide.

- **`Thesis.dc.html`**, "Thesis first, Resale first": the board the live page was built from (MESITA-7670). On top, the eyebrow Our thesis, the line "Empty tables become liquidity and customers." and the link Read the full thesis. Under it two halves. Left, the dark card How Mesita earns: Mesita Resale first, with a Not built yet capsule, then 5% Every sale, US$20 Add a place and US$200 Premier. Right, "We will soon raise our seed round.", one line of who we are, the form (name, email, fund, notes) and the pink Get in touch.
- **Five alternatives Pato turned down**, because each explains on the page what belongs in the thesis: `Main.dc.html` (A, the long story: how it works, three ways to prepay, the agents, then how Mesita earns), `Dark.dc.html` (B, one dark statement and the earn card), `Picture.dc.html` (C, one day at one restaurant drawn as a chart), `Letter.dc.html` (D, written as a letter) and `TwoSides.dc.html` (E, the guest's line beside the restaurant's). They say "cash" where the live page says "liquidity", and "We're raising" where it says "We will soon raise". They are kept to compare, never as copy.

## What stays out

- **A whiteboard.** Its content lives in Claude's own store, not in files, so there is nothing to save as it is. A drawing that must last is drawn again as text: a lifecycle as Mermaid in [Diagrams](../diagrams/README.md).
- **The design system.** Its source is `assets/design-system/`, and its canvas in Claude is built from that.
