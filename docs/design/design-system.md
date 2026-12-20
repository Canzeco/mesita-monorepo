# The design system

**Mesita has one design system, and every app follows it: big plain type, hairlines and capsules, in pink, white and dark, with green for vouchers, blue for Bid Credits and purple for Gift Credits.** It is law (Rules §2; Pato, 2026-12-19, MESITA-7488): new or changed UI in any app uses its tokens and its components, and nothing outside them.

## Where it lives

| What | Where |
|---|---|
| The source: every token, every component's preview and its spec | `assets/design-system/build.py` |
| The tokens an app reads (generated, never hand-edited) | `assets/design-system/tokens.json` |
| The viewer Pato looks at | [the Mesita design system artifact](https://claude.ai/artifact/TuwKAyQxJEmttC5orW1yEf), shared by link |

The repo is the source and the viewer is a copy. To change the look, edit `build.py`, run it, and commit `tokens.json` with it:

```
python3 assets/design-system/build.py <empty folder outside the repo>
```

It writes `tokens.json` beside itself and the viewer's files (previews, specs, the brand book) into the folder. The agent that changed the system then sends that folder's changed files to the viewer in the same session. A change made only in the viewer is lost at the next run.

## The standards

One of each. If a screen needs something that is not on this list, the screen is wrong, not the list; a piece that is truly missing is added to `build.py` first, in its own PR.

| Thing | The standard | Never |
|---|---|---|
| Colours | Pink, white, dark, and three greys | A new colour for a feature |
| Vouchers | Green, always: the card, Discounts, Buy Credits | Green on anything that is not a voucher |
| Bid Credits | Blue, always: the tile, the button, the badge | Blue on anything that is not a bid |
| Gift Credits | Purple, always: the tile and the badge | Purple on anything that is not a gift |
| Main action | One pink capsule a screen, dark words on it | Two pink buttons; white words on pink; a red button |
| Paying | The dark capsule | Pink for the money step |
| Font | The system font (Inter where there is none), weights 400, 600, 700 | A second font; 500 or 800 |
| Text sizes | The eleven in the scale, body 17 | A size in between |
| Corners | 6 (a segment, a tiny mark), 8, 12, 16, 22, or a capsule | Any other radius |
| Spacing | 4, 8, 12, 16, 20, 24, 32 | Any other gap |
| Lines | One 1px hairline | A thicker border, except the ring on a picked voucher |
| Shadows | Card, float, segment | A new shadow |
| Button heights | 50, or 30 in a row | Any other height for a capsule |
| Rows | 44 or taller, in a grouped list | Free-standing bordered rows |
| Status | Five soft tones, on tickets only | A status colour on a button or a tile |
| The map | The `map-*` colours: land, water, park, roads, labels; ink pins, the pink pin for a place that is Premier or sells credits, an ink you-are-here dot | A map colour off the map |
| Other companies' marks | The `mark-*` colours (Apple, Google, Outlook, Visa, Mastercard, Amex, Stripe, Instagram, Facebook, WhatsApp, Messages, Uber Eats, OpenTable), each only inside that company's own mark | A mark colour as a fill, a word or a button |

Outfit writes the word "mesita." and nothing else. Two vouchers exist, Small and Big; the system draws no Welcome voucher (Pato, 2026-12-19). Premier keeps its gold pill. Every amount carries its currency.

## The components

Thirty-two, each with a preview and a spec in `build.py`:

- **Actions:** Button, TaskFoot, Chip.
- **Forms:** Field, Switch, SegmentedControl, AmountKeypad.
- **Status:** StatusBox, Badge, CountBubble, TicketProgress, Steps, Spinner, Skeleton.
- **Rows:** SettingsGroup, SectionCard, StatGrid, DataTable.
- **Chrome:** NavBar, TaskHeader, TabBar, WebNav.
- **Places and money:** PlaceCard, VoucherCard, PayTile, CardFace.
- **Tickets:** TicketCard, Happened.
- **States and overlays:** EmptyState, Window, Sheet, Toast.

The previews are static HTML and CSS, not running code: each app builds the component in its own stack to match.

## What is true today

- **No app wears it yet.** The phone app, the guest web, Admin, Mesita Business and the staff page still draw the looks the rest of this folder, [Brand](../brand/README.md) and [Mobile app › Design system](../mobile-app/design-system.md) describe. Those pages say how the apps look now; this page says where every change must go.
- **Where they disagree, this page wins** for anything new or changed. A page touched for another reason moves the part it touches to the system; nobody restyles a whole app without its own issue.
- **Not in the system yet:** the photo carousel, the like bar with faces, the guest's avatar, the Business side menu, and the icon files (Lucide, by name).
- **Nothing checks it.** No lint or CI gate compares an app to `tokens.json`; the rule holds by review until one exists.
