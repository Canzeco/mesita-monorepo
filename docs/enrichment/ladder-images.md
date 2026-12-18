# Images (step 6)

Step 6 builds the gallery a guest sees: it gathers Google photos and Instagram posts, has a vision model describe each one, has a text model rank them, drops anything that is not a real photo of the place, and lands the best few in storage in three sizes. It runs only inside Enrich; Create mirrors one Google photo and Fast Update never touches the gallery.

**Gather.** Google photos arrive best-first; Instagram posts (Apify `apify~instagram-post-scraper`) newest first, ranked by likes.

**Describe.** Vision (the Image model) describes the top of each source with the saved analysis prompt. Every description opens with a fixed tagged answer, verdict first: `VERDICT: white | gray | black`, then KIND, WHY, QUALITY, LIGHT, SHAPE, NAMED (whether the place's own name is readable on a real sign) and SHOWS.

- **White** shows what being there is like: the room, the bar, a terrace, guests laughing or toasting, a selfie with the place behind, a dish, a drink.
- **Gray** is a real photo that depends on the kind of place: a dark room, a facade with no readable name, staff at work, seasonal decor. A well-shot facade with the name readable is white.
- **Black** is never shown: a flyer or announcement, a promo or price, text drawn over a photo, a menu, a logo graphic, a posed promo portrait, a face with no place visible, a dead room, back of house, a blur. `render/src/images.ts::isBlack` removes a black photo before the rank, so it never lands even when that leaves fewer than Keep; if every photo is black the run keeps gather order and logs one line.

**Rank.** The Text model ranks the set with the saved sorting prompt; it cannot see the photos. It ranks white before gray, works out the kind of place from the descriptions, and leads with a photo that says this place, not any place: the best NAMED sign, facade or room at quality 4+, even gray, then the room, bar, terrace or crowd. A dish leads only when no photo shows the place; at a food-first spot the best dish comes second. It mixes the first six, sends repeats to the end of their tier, and uses a near-square hero only as a tie-breaker, because the guest app shows the hero in a square tile. The prompts change only future runs; stored galleries are not re-ranked. Vision off, or a failed describe, keeps gather order and writes no text.

**Land.** **Keep** is how many land, ten at most. The bytes are copied into `place-images` (the stored setting `enrichSaveImagesToStorage`, on in production; its Mirror switch left Admin › Settings › Places › Creation in MESITA-7318, since Mesita always stores its photos; off, the server would keep source URLs). Every stored original gets three WebP sizes beside it (`@160.webp`, `@640.webp`, `@1280.webp`), rendered by `_shared/places/photo-sizes.ts` through Supabase Storage transformations, two photos at a time with one retry; the same helper serves Create's hero, guest avatars and the Instagram avatar copy.

**Writes:** `places.photos`, the one gallery every reader shows (Enrich overwrites it unless the owner's saved gallery is operator-owned; an empty ranking keeps the saved gallery; [the gallery](../places/gallery-and-photos.md)), and `place_media_assets.analysis_text` (shown under Image metadata).
