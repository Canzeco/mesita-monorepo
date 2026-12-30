# Rewards: the card's picture

> Part of [Rewards](README.md).

The picture is the place's photo under a dark fade, with N of M circles on it. The card page shows it, Apple Wallet uses it as the pass's strip and Google Wallet as its hero. Mesita draws it: there is no outside service.

**No text is ever drawn in it.** The place's name, "3 of 7" and the reward are written by the page and the pass, in the guest's language.

## How it looks

| Layout | Size | Falls to |
| --- | --- | --- |
| `apple`, also the card page | 1125 by 432 | 750 by 288 when the photo is smaller |
| `google` | 1032 by 336 | none |

- **A photo is never enlarged.** One too small for the smallest size gives the brand card: Mesita's ink with a pink glow and the same circles. A place with no photo gets it too.
- **The crop sits a little above the photo's middle,** at 38% of its height, because the circles cover the bottom and a sign is usually near the top. No place stores its own point yet.
- **The circles are white on at least 62% black,** so they can be counted on any photo. A counted visit is a full circle, one to come is a ring.

`_shared/rewards/card-picture.ts` holds all of this and is pure.

## Where it is kept

In the public Storage bucket `reward-cards`, one file per place, photo, layout and state:

```
<place id>/<version>/<layout>-<filled>-of-<total>.png
brand/<renderer>/<layout>-<filled>-of-<total>.png
```

The version is made from the photo's address and the renderer's own version (`r1`). So a new photo or a new count is a new name, and nothing is ever rewritten or cleared. When the drawing itself changes, raise `RENDERER` in `card-picture-store.ts` and every card is drawn again. Old files stay behind, a few hundred KB each. No policy opens the bucket: a picture is read by its address, and nobody can list it.

## When it is drawn

On the first read that needs it, in the background. **The card never waits for its picture:** `consumer-reward-card-get` answers the address when the file is ready and null when it is not, and the page shows the place's plain photo meanwhile.

1. The door reads `reward_card_pictures`, one row per picture. Drawn, it answers `stored_path`.
2. If not, it takes a claim (`reward_card_picture_claim`), so many guests at once make one draw. A picture gets three tries, two minutes apart, then one a day.
3. The one that took it calls `internal-reward-card-draw`, which draws, stores the file and writes the row. It is its own function so that a draw that fails or runs out of memory never touches a guest's card.

**A fault is never kept as a picture.** A photo that cannot be read stores nothing and leaves the reason in `last_error`. Only photos in Mesita's own Storage are read, through its resizer, which answers a JPEG or PNG at the right width.

The renderer is resvg, 2.4 MB of WebAssembly. The first draw copies it from a public address into the bucket (`renderer/`), and it never runs unless its hash is the one in `_shared/core/image-renderer.ts`, which the [automatic card colour](../business-app/card-colour.md) also uses.

To draw one again by hand, delete its row: the next read of that card draws it.
