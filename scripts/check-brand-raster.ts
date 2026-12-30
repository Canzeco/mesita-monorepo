// check-brand-raster.ts — the PNG, PDF and favicon logo exports, and the phone
// apps' icons and splash, carry the
// colours assets/brand/brand.json names today (MESITA-5658).
//
//   deno task sync-brand:raster:check
//
// scripts/render-brand-raster.mjs draws those exports with a local Chrome, so
// no workflow can redraw them and compare. This check needs no browser: it
// reads the colours out of the files. A PNG is inflated and its opaque pixels
// counted by colour; a PDF's content streams are inflated and their fill and
// stroke colours listed. Both must be exactly the colours of the export's
// variant: brand pink for -color, brand-ink for -black, white for -white, pink
// and white for the badge.
//
// MESITA-5592 changed brand-ink's hex and the eight black exports stayed in
// the old colour until a reviewer saw it. This is the check that was missing.
//
// It checks colour only, not geometry: an export drawn from an older outline
// in today's colour passes.

import { inflateSync } from "node:zlib";
import { dirname, fromFileUrl, join } from "@std/path";

const RERENDER = "node scripts/render-brand-raster.mjs";

export type Brand = {
  color: {
    pink: Record<string, { hex: string }>;
    role: Record<string, { hex?: string }>;
  };
  phoneIcons: { consumer: string; business: string; wallet: string };
};

const WHITE = "#ffffff";

/** The fill colours of one export, by its file name without the extension.
 * The same table as scripts/sync-brand.ts (the -color, -black and -white
 * variants, and the badge); the check also holds it to the SVG the export is
 * drawn from, so the two cannot part. */
function expectedColors(base: string, brand: Brand): string[] {
  const pink = brand.color.pink["500"].hex;
  const ink = brand.color.role["brand-ink"].hex!;
  if (base === "mark-badge") return [pink, WHITE];
  if (base === "phone-icon-consumer") return [brand.phoneIcons.consumer, WHITE];
  if (base === "phone-icon-business") return [brand.phoneIcons.business, WHITE];
  if (base === "phone-icon-wallet") return [brand.phoneIcons.wallet, WHITE];
  if (base === "phone-android-foreground") return [WHITE];
  if (base.endsWith("-color")) return [pink];
  if (base.endsWith("-black")) return [ink];
  if (base.endsWith("-white")) return [WHITE];
  throw new Error(`${base}: not a known export variant (-color, -black, -white or mark-badge)`);
}

/** favicon/<name>.png is drawn from svg/<source>.svg (render-brand-raster.mjs). */
const FAVICONS: Record<string, string> = { browser: "mark-color", iphone: "mark-badge" };

/** Each phone icon is drawn from svg/<source>.svg (render-brand-raster.mjs). */
const PHONE: Record<string, string> = {
  "apps/mobile/consumer/assets/icon.png": "phone-icon-consumer",
  "apps/mobile/business/assets/icon.png": "phone-icon-business",
  "apps/mobile/wallet/assets/icon.png": "phone-icon-wallet",
  "apps/mobile/shared/assets/android-foreground.png": "phone-android-foreground",
  "apps/mobile/shared/assets/splash.png": "mark-color",
};

const hex = (r: number, g: number, b: number) =>
  "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");

/** Share of the opaque pixels each colour holds, largest first. */
function pngColors(bytes: Uint8Array): [string, number][] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const signature = [137, 80, 78, 71, 13, 10, 26, 10];
  if (signature.some((b, i) => bytes[i] !== b)) throw new Error("not a PNG");
  let width = 0, height = 0, channels = 0;
  const idat: Uint8Array[] = [];
  for (let at = 8; at < bytes.length;) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      const [depth, colorType, , , interlace] = data.subarray(8);
      channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
      if (depth !== 8 || !channels || interlace) {
        throw new Error(
          `PNG is not 8-bit RGB or RGBA, non-interlaced (depth ${depth}, colour type ${colorType})`,
        );
      }
    } else if (type === "IDAT") idat.push(data);
    at += 12 + length;
  }
  const packed = new Uint8Array(idat.reduce((n, c) => n + c.length, 0));
  idat.reduce((at, c) => (packed.set(c, at), at + c.length), 0);
  const raw = inflateSync(packed);

  // Undo the per-row filters (PNG spec, section 9), in place.
  const stride = width * channels;
  const px = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * stride, src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[row + x - channels] : 0;
      const b = y ? px[row + x - stride] : 0;
      const c = y && x >= channels ? px[row + x - stride - channels] : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[row + x] = (raw[src + x] + add) & 255;
    }
  }

  const counts = new Map<number, number>();
  let opaque = 0;
  for (let i = 0; i < px.length; i += channels) {
    if (channels === 4 && px[i + 3] !== 255) continue;
    opaque++;
    const key = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts]
    .map(([key, n]): [string, number] => [hex(key >> 16, (key >> 8) & 255, key & 255), n / opaque])
    .sort((a, b) => b[1] - a[1]);
}

/** Every fill and stroke colour the PDF's content streams set. */
function pdfColors(bytes: Uint8Array): string[] {
  // Latin-1 keeps one character per byte, so offsets in the text are offsets
  // in the file.
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  const found = new Set<string>();
  const to255 = (v: string) => Math.round(Number(v) * 255);
  for (const m of text.matchAll(/stream\r?\n/g)) {
    const start = m.index! + m[0].length;
    const end = text.indexOf("endstream", start);
    if (end < 0) continue;
    let content: string;
    try {
      content = new TextDecoder("latin1").decode(inflateSync(bytes.subarray(start, end)));
    } catch {
      continue; // not a deflated stream (an image, a font, metadata)
    }
    for (const c of content.matchAll(/(?<![\w.])([\d.]+) ([\d.]+) ([\d.]+) (?:rg|RG)\b/g)) {
      found.add(hex(to255(c[1]), to255(c[2]), to255(c[3])));
    }
    for (const c of content.matchAll(/(?<![\w.] ?)([\d.]+) [gG]\b/g)) {
      found.add(hex(to255(c[1]), to255(c[1]), to255(c[1])));
    }
  }
  return [...found].sort();
}

// A colour that holds this share of a PNG's opaque pixels is a drawn colour,
// not the blend along an edge. The smallest drawn colour today is the badge's
// white mark; the largest edge blend is far under one in a thousand.
const DRAWN = 0.02;

const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join();

/** Every export under `root`/assets/brand whose colours are not the brand's. */
export async function staleRasters(root: string, brand: Brand): Promise<string[]> {
  const dir = join(root, "assets", "brand");
  const stale: string[] = [];
  const names = async (sub: string, ext: string) => {
    const out: string[] = [];
    for await (const e of Deno.readDir(join(dir, sub))) {
      if (e.isFile && e.name.endsWith(ext)) out.push(e.name.slice(0, -ext.length));
    }
    return out.sort();
  };

  const check = async (rel: string, base: string, read: (b: Uint8Array) => string[]) => {
    const want = expectedColors(base, brand);
    const svg = await Deno.readTextFile(join(dir, "svg", `${base}.svg`));
    const svgFills = [...new Set([...svg.matchAll(/fill="(#[0-9a-f]{6})"/g)].map((m) => m[1]))];
    if (!same(svgFills, want)) {
      stale.push(
        `assets/brand/svg/${base}.svg is filled ${svgFills.join(" ")}, brand.json says ${
          want.join(" ")
        }: run deno task sync-brand, or bring expectedColors in scripts/check-brand-raster.ts in line with scripts/sync-brand.ts`,
      );
      return;
    }
    const got = read(await Deno.readFile(join(root, rel)));
    if (!same(got, want)) {
      stale.push(
        `${rel} is drawn in ${got.join(" ") || "no colour"}, brand.json says ${
          want.join(" ")
        }`,
      );
    }
  };
  const png = (b: Uint8Array) => pngColors(b).filter(([, share]) => share >= DRAWN).map(([c]) => c);

  for (const base of await names("png", ".png")) await check(`assets/brand/png/${base}.png`, base, png);
  for (const base of await names("pdf", ".pdf")) await check(`assets/brand/pdf/${base}.pdf`, base, pdfColors);
  for (const name of await names("favicon", ".png")) {
    const base = FAVICONS[name];
    if (!base) {
      stale.push(
        `assets/brand/favicon/${name}.png has no source in scripts/check-brand-raster.ts FAVICONS`,
      );
      continue;
    }
    await check(`assets/brand/favicon/${name}.png`, base, png);
  }
  for (const [rel, base] of Object.entries(PHONE)) await check(rel, base, png);
  return stale;
}

if (import.meta.main) {
  const root = dirname(dirname(fromFileUrl(import.meta.url)));
  const brand = JSON.parse(await Deno.readTextFile(join(root, "assets", "brand", "brand.json")));
  const stale = await staleRasters(root, brand);
  if (stale.length) {
    console.error(
      `check-brand-raster: ${stale.length} export(s) are not in the brand's colours:\n` +
        stale.map((s) => `  ${s}`).join("\n") +
        `\n\nRedraw them on a machine with Chrome and commit the result:\n  ${RERENDER}\n` +
        `Never edit an export by hand.`,
    );
    Deno.exit(1);
  }
  console.log("check-brand-raster: every PNG, PDF, favicon and phone icon export is in the brand's colours.");
}
