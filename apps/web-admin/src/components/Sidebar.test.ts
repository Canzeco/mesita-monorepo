import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTIVITY_NAV, CONFIGURATIONS_NAV, EXTRA_NAV, MANAGE_NAV, SECURITY_NAV } from "./Sidebar";

const APP = join(__dirname, "..", "app", "(app)");

// The rail's labels and order are free to change; what breaks the console is
// a row that lights with another or opens no page.
const RAILS = {
  Configurations: CONFIGURATIONS_NAV,
  Activity: ACTIVITY_NAV,
  Security: SECURITY_NAV,
  Extra: EXTRA_NAV,
  Manage: MANAGE_NAV,
};

describe.each(Object.entries(RAILS))("%s rail", (_name, rail) => {
  it("gives each row its own page, so exactly one row lights", () => {
    const hrefs = rail.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    // isNavActive is a prefix match: no row's href may prefix another's.
    for (const a of hrefs)
      for (const b of hrefs)
        if (a !== b) expect(b.startsWith(`${a}/`), `${a} lights on ${b}`).toBe(false);
    for (const href of hrefs)
      expect(existsSync(join(APP, ...href.split("/").filter(Boolean), "page.tsx")), href).toBe(true);
  });
});

// Pato, 2026-12-04 (MESITA-5706): Money issues is a card on Offers, not a
// page; its old address redirects there (next.config.ts).
describe("Manage rail", () => {
  it("has no Money issues row or page", () => {
    expect(MANAGE_NAV.map((i) => i.href)).not.toContain("/money-issues");
    expect(existsSync(join(APP, "money-issues"))).toBe(false);
  });
});
