// @vitest-environment happy-dom
// MESITA-5145, Prepay-only MVP: Home's Reserve · Prepay row, Search's map band
// (Premier · Reserve · Prepay, Reserve and Prepay black) and no cashback on
// any card.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/browser", () => ({ useLazyBrowserSupabase: () => () => null }));
vi.mock("@/lib/analytics/track", () => ({ trackEvent: () => {} }));
vi.mock("@/components/consumer/nav/PushLink", () => ({
  PushLink: ({ children, href, className, ...rest }: { children: React.ReactNode; href: string; className?: string }) => (
    <a href={href} className={className} {...rest}>
      {children}
    </a>
  ),
}));

import type { OfferInput } from "@mesita/place-profile";
import { cardOfferBoxes, PlaceBannerRow } from "./offer-button";

const SELLS: OfferInput = { sell: ["voucher_1000", "voucher_200"], cashback_pct: 5, vouchers_on_sale: true };

function row(props: Partial<Parameters<typeof PlaceBannerRow>[0]>): HTMLElement {
  const html = renderToStaticMarkup(
    <PlaceBannerRow name="Probe" placeId="p1" reserveHref="/reserve" offerHref="/place" reservable={false} {...props} />,
  );
  const host = document.createElement("div");
  host.innerHTML = html;
  return host;
}

describe("Home card row (MESITA-5145)", () => {
  it("puts Reserve and Prepay in one row of equal halves", () => {
    const host = row({ halves: true, reservable: true, offers: SELLS, className: "gap-2" });
    const grid = host.firstElementChild as HTMLElement;
    expect(grid.className).toContain("auto-cols-fr");
    expect(grid.className).toContain("gap-2");
    const cells = [...grid.children];
    expect(cells.map((c) => c.textContent)).toEqual(["Reserve", "Prepay15% Bonus"]);
    // Reserve red with its calendar; Prepay green, its plus inside the percent box (MESITA-5153).
    expect(cells[0].className).toContain("bg-reserve");
    expect(cells[0].querySelector("svg")).not.toBeNull();
    expect(cells[1].className).toContain("bg-[#00D66F]");
    expect(cells[1].querySelector("[data-card-percent] svg")).not.toBeNull();
    expect(cells[1].querySelectorAll("svg")).toHaveLength(1);
  });

  it("gives either one alone the full row, and draws nothing with neither", () => {
    expect([...(row({ halves: true, reservable: true }).firstElementChild as HTMLElement).children].map((c) => c.textContent)).toEqual(["Reserve"]);
    expect([...(row({ halves: true, offers: SELLS }).firstElementChild as HTMLElement).children].map((c) => c.textContent)).toEqual(["Prepay15% Bonus"]);
    expect(row({ halves: true, offers: { sell: [], cashback_pct: 5 } }).innerHTML).toBe("");
  });

  it("reads the viewer's first buyable voucher: a used Welcome is not in sell", () => {
    expect(cardOfferBoxes({ sell: ["voucher_welcome", "voucher_1000"] })[0]?.words).toBe("Prepay +50% Bonus");
    expect(cardOfferBoxes({ sell: ["voucher_1000", "voucher_200"] })[0]?.words).toBe("Prepay +15% Bonus");
  });
});

describe("Search map band (MESITA-5145)", () => {
  it("shows only Premier, Reserve and Prepay, with Reserve and Prepay black", () => {
    const host = row({ mono: true, premier: true, reservable: true, offers: SELLS });
    const grid = host.firstElementChild as HTMLElement;
    expect(grid.getAttribute("data-place-banner")).toBe("premier-reserve-prepay");
    const cells = [...grid.children] as HTMLElement[];
    expect(cells.map((c) => c.textContent)).toEqual(["Premier", "Reserve", "Prepay15% Bonus"]);
    expect(cells[0].className).toContain("bg-[#E9C46A]");
    expect(cells[1].className).toContain("bg-neutral-950");
    expect(cells[2].className).toContain("bg-neutral-950");
  });
});

describe("no cashback on a card (MESITA-5145)", () => {
  it("never renders Cashback or Pay N%", () => {
    for (const props of [
      { halves: true, reservable: true, offers: SELLS },
      { mono: true, premier: true, reservable: true, offers: SELLS },
      { halves: true, offers: { sell: [], cashback_pct: 10, returning_pct: 10 } as OfferInput },
    ]) {
      const text = row(props).textContent ?? "";
      expect(text).not.toMatch(/cashback/i);
      expect(text).not.toMatch(/\bPay\s*\d+%/);
    }
    expect(cardOfferBoxes({ sell: [], cashback_pct: 10 })).toEqual([]);
  });
});
