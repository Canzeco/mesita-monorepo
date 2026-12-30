import { describe, expect, it } from "vitest";

import { NextRequest } from "next/server";

import { GET } from "@/app/app/return/route";
import { appReturnLink, appReturnPage, guestAppLink, isAppPath } from "@/lib/app-return";
import { proxy } from "@/proxy";

// /app/return sends a phone back into the app after Stripe Checkout
// (MESITA-6289). The guard: it may only ever leave for mesita://<app path>,
// never for another site (an open redirect on a mesita.ai host).

const link = (query: string) => appReturnLink(new URLSearchParams(query));

describe("the app return address", () => {
  it("sends an app path on, with the flow's parameters after its own", () => {
    expect(link("to=%2Fplace%2Fabc%2Fupgrade&refill=cs_test_1")).toBe("mesita://place/abc/upgrade?refill=cs_test_1");
    expect(link("to=%2Freserve%2Fabc%3Fpro%3D1&plan=cs_test_2")).toBe("mesita://reserve/abc?pro=1&plan=cs_test_2");
    expect(link("to=%2Fplace%2Fadd-done&place_create=row-1&cancel=1")).toBe("mesita://place/add-done?place_create=row-1&cancel=1");
    expect(link("to=%2Fme%2Fplan")).toBe("mesita://me/plan");
  });

  it("sends another build to its own scheme, and only for a known app=", () => {
    expect(link("to=%2Fme%2Fplan&app=dev&plan=cs_1")).toBe("mesita-dev://me/plan?plan=cs_1");
    expect(link("to=%2Fbusiness%2Fadd&app=business&place_create=1")).toBe("mesita-business://business/add?place_create=1");
    expect(link("to=%2Fbusiness%2Fadd&app=business-dev")).toBe("mesita-business-dev://business/add");
    expect(link("to=%2Fwallet&app=wallet&refill=cs_1")).toBe("mesita-wallet://wallet?refill=cs_1");
    expect(link("to=%2Fwallet&app=wallet-dev")).toBe("mesita-wallet-dev://wallet");
    // An app this page does not know is not sent into Mesita (MESITA-8062).
    expect(link("to=%2Fme%2Fplan&app=https%3A%2F%2Fevil.example")).toBeNull();
    expect(link("to=%2Fme%2Fplan&app=constructor")).toBeNull();
  });

  it("refuses anything that is not a path of the app", () => {
    for (const to of [
      "",
      "place/1",
      "//evil.example",
      "//evil.example/place/1",
      "/\\evil.example",
      "\\\\evil.example",
      "https://evil.example",
      "javascript:alert(1)",
      "mesita://place/1",
      "/place/1#x",
      "/place/<script>",
      '/place/"x',
      "/place/1 2",
      "/place/@evil.example",
      "/place/1?next=https://evil.example",
    ]) {
      expect(isAppPath(to), to).toBe(false);
      expect(link(`to=${encodeURIComponent(to)}&refill=cs_1`), to).toBeNull();
    }
    expect(link("refill=cs_1")).toBeNull();
  });

  it("encodes what the flow appended, so it cannot change the address", () => {
    const out = link(`to=%2Fme%2Fplan&plan=${encodeURIComponent('"><script>x</script>')}`);
    expect(out).toBe("mesita://me/plan?plan=%22%3E%3Cscript%3Ex%3C%2Fscript%3E");
    expect(appReturnPage(out ?? "")).not.toContain("<script>x");
  });

  it("answers 400 and names no address for a wrong `to`", async () => {
    const res = GET(new Request("https://landing.mesita.ai/app/return?to=%2F%2Fevil.example&refill=cs_1"));
    expect(res.status).toBe(400);
    expect(await res.text()).not.toContain("evil.example");
  });

  it("answers a page that leaves for the app and keeps the button", async () => {
    const res = GET(new Request("https://landing.mesita.ai/app/return?to=%2Fme%2Fplan&plan=cs_test_3"));
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('href="mesita://me/plan?plan=cs_test_3"');
    expect(html).toContain("Open Mesita");
    expect(html).toContain('window.location.replace("mesita://me/plan?plan=cs_test_3")');
  });
});

describe("a guest link on the web", () => {
  const guest = (url: string) => {
    const u = new URL(url);
    return guestAppLink(u.pathname, u.searchParams);
  };

  it("opens the same path in the app, query and all", () => {
    expect(guest("https://mesita.ai/g/abc123")).toBe("mesita://g/abc123");
    expect(guest("https://mesita.ai/place/9f2c-taqueria?s=XY12")).toBe("mesita://place/9f2c-taqueria?s=XY12");
    expect(guest("https://mesita.ai/pay/place/9f2c")).toBe("mesita://pay/place/9f2c");
    expect(guest("https://mesita.ai/me/reservations")).toBe("mesita://me/reservations");
    // A Referrals link (MESITA-6283) opens Add a place with its code.
    expect(guest("https://mesita.ai/r/BCDFGH23")).toBe("mesita://r/BCDFGH23");
  });

  it("leaves every other path to this site's 404", () => {
    for (const url of ["https://mesita.ai/", "https://mesita.ai/terms", "https://mesita.ai/wp-admin", "https://mesita.ai/gx/1"]) {
      expect(guest(url), url).toBeNull();
    }
  });

  it("never offers a link that leaves the app", async () => {
    // A query only ever rides inside the app's own address, encoded.
    expect(guest("https://mesita.ai/place/1?next=https://evil.example")).toBe("mesita://place/1?next=https%3A%2F%2Fevil.example");
    expect(guest("https://mesita.ai//evil.example/place")).toBeNull();
    const ok = await proxy(new NextRequest("https://mesita.ai/g/abc")).text();
    expect(ok).toContain('href="mesita://g/abc"');
    expect(ok).not.toContain("<script>");
  });
});
