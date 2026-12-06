import { describe, expect, it } from "vitest";
import { isSameOriginRequest } from "./same-origin";

const ORIGIN = "https://business.mesita.ai";
const h = (init: Record<string, string>) => new Headers(init);

// Logout CSRF (MESITA-6035): only the app itself may end a session.
describe("isSameOriginRequest", () => {
  it("passes the app's own pages and redirects, and a typed address", () => {
    expect(isSameOriginRequest(h({ "sec-fetch-site": "same-origin" }), ORIGIN)).toBe(true);
    expect(isSameOriginRequest(h({ "sec-fetch-site": "none" }), ORIGIN)).toBe(true);
  });

  it("refuses a request another site started, whatever Referer claims", () => {
    expect(isSameOriginRequest(h({ "sec-fetch-site": "cross-site", referer: `${ORIGIN}/places` }), ORIGIN)).toBe(false);
    expect(isSameOriginRequest(h({ "sec-fetch-site": "same-site" }), ORIGIN)).toBe(false);
  });

  it("falls back to Origin, then Referer, without Sec-Fetch-Site", () => {
    expect(isSameOriginRequest(h({ origin: ORIGIN }), ORIGIN)).toBe(true);
    expect(isSameOriginRequest(h({ referer: `${ORIGIN}/account` }), ORIGIN)).toBe(true);
    expect(isSameOriginRequest(h({ origin: "https://evil.example" }), ORIGIN)).toBe(false);
    expect(isSameOriginRequest(h({ referer: "https://business.mesita.ai.evil.example/" }), ORIGIN)).toBe(false);
    expect(isSameOriginRequest(h({ referer: "not a url" }), ORIGIN)).toBe(false);
  });

  it("refuses a request that names no source at all", () => {
    expect(isSameOriginRequest(h({}), ORIGIN)).toBe(false);
  });
});
