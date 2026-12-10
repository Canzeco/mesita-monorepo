import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import PrivacyPage from "@/app/privacy/page";
import TermsPage from "@/app/terms/page";
import Home from "@/app/page";
import { AboutBody } from "@/components/landing/about-body";
import { BusinessPage } from "@/components/guest/business/BusinessPage";
import { PricingPage } from "@/components/landing/pricing-page";
import AppPage from "@/app/(guest)/app/page";

// RETIRED NAMES STAY OFF landing.mesita.ai. The page sells 🦚 Main's eleven products
// (MESITA-3106), money products included. What Main retired must not come
// back through the landing: the Diamond and membership tiers, the staff
// hosts the MVP deleted (check., validate.), and money back on a payment
// (retired for good by MESITA-4191 and MESITA-4194: vouchers are the only
// offer). Wallet, ticket and tip are live product words (MESITA-6129).

const RETIRED =
  /\b(diamond|memberships?|cash ?backs?)\b|check\.mesita\.ai|validate\.mesita\.ai/i;

/** What a visitor reads, plus every href: tags out, links kept. */
function visible(el: ReactElement): string {
  const html = renderToStaticMarkup(el);
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  const text = html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
  return `${text} ${hrefs.join(" ")}`;
}

describe("landing.mesita.ai names no retired product", () => {
  const pages: [string, ReactElement][] = [
    ["/", <Home key="home" />],
    // The guest web's pages, rendered without their layout (it answers 404
    // while GUEST_WEB is off, as it is here).
    ["/business", <BusinessPage key="business" />],
    ["the landing (es-MX)", <AboutBody key="about-es" lang="es" />],
    ["/app", <AppPage key="app" />],
    ["/pricing", <PricingPage key="pricing" lang="en" />],
    ["/pricing (es-MX)", <PricingPage key="pricing-es" lang="es-MX" />],
    ["/pricing (pt-BR)", <PricingPage key="pricing-pt" lang="pt-BR" />],
    ["/terms", <TermsPage key="terms" />],
    ["/privacy", <PrivacyPage key="privacy" />],
  ];

  for (const [route, el] of pages) {
    it(`${route} names no retired product and links no deleted host`, () => {
      expect(visible(el).match(RETIRED)?.[0] ?? null).toBeNull();
    });
  }

  it("the pattern bites", () => {
    expect(RETIRED.test("Diamond membership")).toBe(true);
    expect(RETIRED.test("https://check.mesita.ai/ABC")).toBe(true);
    expect(RETIRED.test("5% cash back")).toBe(true);
    expect(RETIRED.test("Discounted Prepayments")).toBe(false);
  });
});
