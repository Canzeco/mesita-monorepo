// A brand colour change that is not followed by a redraw of the PNG, PDF and
// favicon exports fails the check (MESITA-5658). Unwanted stale output is the
// loss this guards: MESITA-5592 shipped eight exports in the old ink.

import { assertEquals } from "@std/assert";
import { dirname, fromFileUrl, join } from "@std/path";
import { type Brand, staleRasters } from "./check-brand-raster.ts";

const root = dirname(dirname(fromFileUrl(import.meta.url)));
const brandDir = join(root, "assets", "brand");
const brand: Brand = JSON.parse(await Deno.readTextFile(join(brandDir, "brand.json")));

const PHONE = [
  "apps/mobile/business/assets/icon.png",
  "apps/mobile/consumer/assets/icon.png",
  "apps/mobile/mini/assets/icon.png",
  "apps/mobile/shared/assets/android-foreground.png",
  "apps/mobile/shared/assets/splash.png",
];

/** A copy of assets/brand where brand.json and the SVGs carry `to` in place of
 * `from`, as after an edit and `deno task sync-brand`, and the PNG, PDF and
 * favicon exports are the ones in the repo: nobody redrew them. */
async function afterColorChange(from: string, to: string): Promise<[string, Brand]> {
  const tmp = await Deno.makeTempDir({ prefix: "MESITA-5658-brand-" });
  for (const sub of ["svg", "png", "pdf", "favicon"]) {
    await Deno.mkdir(join(tmp, "assets", "brand", sub), { recursive: true });
    for await (const e of Deno.readDir(join(brandDir, sub))) {
      const src = join(brandDir, sub, e.name), dst = join(tmp, "assets", "brand", sub, e.name);
      if (sub === "svg") {
        await Deno.writeTextFile(dst, (await Deno.readTextFile(src)).replaceAll(from, to));
      } else await Deno.copyFile(src, dst);
    }
  }
  for (const rel of PHONE) {
    await Deno.mkdir(dirname(join(tmp, rel)), { recursive: true });
    await Deno.copyFile(join(root, rel), join(tmp, rel));
  }
  return [tmp, JSON.parse(JSON.stringify(brand).replaceAll(from, to))];
}

const files = (stale: string[]) => stale.map((s) => s.split(" ")[0]).sort();

Deno.test("the exports in the repo are in the brand's colours", async () => {
  assertEquals(await staleRasters(root, brand), []);
});

Deno.test("a new brand-ink without a redraw fails every black export", async () => {
  const ink = brand.color.role["brand-ink"].hex!;
  const [tmp, changed] = await afterColorChange(ink, "#101010");
  try {
    const stale = await staleRasters(tmp, changed);
    assertEquals(
      files(stale),
      ["logo-horizontal", "logo-stacked", "mark", "wordmark"].flatMap((n) => [
        `assets/brand/pdf/${n}-black.pdf`,
        `assets/brand/png/${n}-black.png`,
      ]).sort(),
    );
    assertEquals(
      stale[0],
      `assets/brand/png/logo-horizontal-black.png is drawn in ${ink}, brand.json says #101010`,
    );
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("a new brand pink without a redraw fails the colour exports, the badge, the favicons, Mesita's icon and the splash", async () => {
  const [tmp, changed] = await afterColorChange(brand.color.pink["500"].hex, "#ff0080");
  try {
    assertEquals(
      files(await staleRasters(tmp, changed)),
      [
        ...["logo-horizontal-color", "logo-stacked-color", "mark-color", "wordmark-color", "mark-badge"]
          .flatMap((n) => [`assets/brand/pdf/${n}.pdf`, `assets/brand/png/${n}.png`]),
        "assets/brand/favicon/browser.png",
        "assets/brand/favicon/iphone.png",
        "apps/mobile/consumer/assets/icon.png",
  "apps/mobile/mini/assets/icon.png",
        "apps/mobile/shared/assets/splash.png",
      ].sort(),
    );
  } finally {
    await Deno.remove(tmp, { recursive: true });
  }
});

Deno.test("brand.json changed and sync-brand not run: the SVG is named, with its command", async () => {
  const changed: Brand = JSON.parse(
    JSON.stringify(brand).replaceAll(brand.color.role["brand-ink"].hex!, "#101010"),
  );
  const stale = await staleRasters(root, changed);
  assertEquals(stale.length, 8);
  assertEquals(stale.every((s) => s.includes("run deno task sync-brand")), true);
});
