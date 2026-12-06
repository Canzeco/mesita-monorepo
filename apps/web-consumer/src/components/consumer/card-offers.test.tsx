// @vitest-environment happy-dom
// MESITA-5145, Prepay-only MVP: what Home's card and Search's map band offer
// (Reserve, Offers at the viewer's first buyable voucher, Premier on the
// band) and no cashback on any card. Their classes and layout are not pinned
// (MESITA-6055).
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

const SELLS: OfferInput = { sell: ["voucher_1000", "voucher_200"], voucher_pct: { voucher_1000: 15, voucher_200: 10 }, vouchers_on_sale: true };

function row(props: Partial<Parameters<typeof PlaceBannerRow>[0]>): HTMLElement {
  const html = renderToStaticMarkup(
    <PlaceBannerRow name="Probe" placeId="p1" reserveHref="/reserve" offerHref="/place" reservable={false} {...props} />,
  );
  const host = document.createElement("div");
  host.innerHTML = html;
  return host;
}

describe("Home card row (MESITA-5145)", () => {
  it("offers Reserve and Offers, either one alone, and nothing with neither", () => {
    expect([...(row({ halves: true, reservable: true, offers: SELLS }).firstElementChild as HTMLElement).children].map((c) => c.textContent)).toEqual(["Reserve", "Offers15%"]);
    expect([...(row({ halves: true, reservable: true }).firstElementChild as HTMLElement).children].map((c) => c.textContent)).toEqual(["Reserve"]);
    expect([...(row({ halves: true, offers: SELLS }).firstElementChild as HTMLElement).children].map((c) => c.textContent)).toEqual(["Offers15%"]);
    expect(row({ halves: true, offers: { sell: [] } }).innerHTML).toBe("");
  });

  it("never leads with Welcome, gone for the MVP (MESITA-6212)", () => {
    expect(cardOfferBoxes({ sell: ["voucher_welcome", "voucher_1000"], voucher_pct: { voucher_welcome: 50, voucher_1000: 15 } })[0]?.words).toBe("Offers +15%");
    expect(cardOfferBoxes({ sell: ["voucher_1000", "voucher_200"], voucher_pct: { voucher_1000: 15, voucher_200: 10 } })[0]?.words).toBe("Offers +15%");
  });
});

describe("Search map band (MESITA-5145)", () => {
  it("shows only Premier, Reserve and Offers", () => {
    const host = row({ mono: true, premier: true, reservable: true, offers: SELLS });
    const cells = [...(host.firstElementChild as HTMLElement).children];
    expect(cells.map((c) => c.textContent)).toEqual(["Premier", "Reserve", "Offers15%"]);
  });
});

describe("no cashback on a card (MESITA-5145)", () => {
  it("never renders Cashback or Pay N%", () => {
    for (const props of [
      { halves: true, reservable: true, offers: SELLS },
      { mono: true, premier: true, reservable: true, offers: SELLS },
      { halves: true, offers: { sell: [], cashback_pct: 10, returning_pct: 10 } as unknown as OfferInput },
    ]) {
      const text = row(props).textContent ?? "";
      expect(text).not.toMatch(/cashback/i);
      expect(text).not.toMatch(/\bPay\s*\d+%/);
    }
    expect(cardOfferBoxes({ sell: [] })).toEqual([]);
  });
});
