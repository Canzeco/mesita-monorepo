// MVP test rule (MESITA-2600): only the runtime/iOS guard stays; UI pins were removed (MESITA-2601).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// THE APP NEVER ZOOMS ITSELF; THE GUEST CAN ALWAYS PINCH (MESITA-6043).
//
// The reported failure was a tap on the search input scaling the whole app:
// iOS zooms the page whenever a focused field renders below 16px. The fix is
// the CAUSE — a 16px floor on touch form controls — not a lock on the guest's
// own pinch, which WCAG 1.4.4 requires the page to allow.
//
// This is a source-level guard on purpose: the behaviour needs a real engine
// with a real soft keyboard, which jsdom has not.

const SRC = join(__dirname, "..", "..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");

describe("the frame never zooms itself", () => {
  it("leaves pinch-zoom to the guest — no maximum scale, no user-scalable=no", () => {
    const layout = read("app/layout.tsx");
    expect(layout).toContain("export const viewport");
    expect(layout).not.toContain("maximumScale");
    expect(layout).not.toContain("userScalable");
    // The keyboard fix shares this export; pin it so the zoom edit cannot
    // quietly drop it.
    expect(layout).toContain('interactiveWidget: "resizes-content"');
  });

  it("floors touch form controls at 16px — the CAUSE, not the gesture", () => {
    const css = read("app/globals.css");
    // Below 16px iOS zooms the page on focus and no viewport meta stops it.
    expect(css).toContain("@media (hover: none) and (pointer: coarse)");
    expect(css).toMatch(/textarea\s*\{\s*font-size:\s*1rem;/);
    // The floor must stay OUTSIDE @layer: layer order beats specificity, so a
    // `text-sm` utility wins over anything written inside @layer base.
    const floorAt = css.indexOf("@media (hover: none) and (pointer: coarse)");
    expect(floorAt).toBeGreaterThan(-1);
    expect(css.slice(floorAt)).not.toContain("@layer");
    // A floor that shrinks the fields already above it is not a floor.
    expect(css).toContain('[data-field-size="lg"]');
    expect(read("components/auth/PhoneOtpForm.tsx")).toContain(
      'data-field-size="lg"',
    );
  });

  it("kills double-tap zoom and sideways pan without touching the map", () => {
    const css = read("app/globals.css");
    // `manipulation`, NOT `none`/`pan-x pan-y`: the map needs the pinch
    // touches to reach its own handler. touch-action only ever narrows, so
    // SwipeDeck's `touch-none` still wins where it is set.
    expect(css).toContain("touch-action: manipulation");
    expect(css).not.toContain("touch-action: none");
    // `clip`, not `hidden` — `hidden` makes a scroll container and kills
    // `position: sticky` in every descendant.
    expect(css).toContain("overflow-x: clip");
    // `none`, not `contain`: the root has no parent to chain to, so `contain`
    // leaves the page rubber-band exactly where it is.
    expect(css).toContain("overscroll-behavior: none");
    expect(css).toContain("text-size-adjust: 100%");
  });
});
