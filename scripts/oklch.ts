// scripts/oklch.ts — the one oklch -> sRGB converter the brand scripts share
// (sync-brand.ts for the web, sync-brand-mobile.ts for the phone). A colour outside
// sRGB is refused (null), never clamped: a browser would clip it and a phone would
// ship a different colour than the one the brand states.

/** oklch(L C h) to sRGB bytes, or null when a channel falls outside sRGB. */
export function oklchToSrgb8(L: number, C: number, hDeg: number): [number, number, number] | null {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mm = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * mm + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * mm - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * mm + 1.707614701 * s,
  ];
  if (linear.some((v) => v < -0.0005 || v > 1.0005)) return null;
  const [r, g, bl] = linear
    .map((v) => Math.min(1, Math.max(0, v)))
    .map((v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))
    .map((v) => Math.round(v * 255));
  return [r!, g!, bl!];
}
