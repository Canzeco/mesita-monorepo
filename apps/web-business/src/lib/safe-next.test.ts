import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-next";

// Auth (MVP rule): a `next` value must never send a signed-in owner off the app.
describe("safeNextPath", () => {
  it("keeps the app's own paths", () => {
    expect(safeNextPath("/places/abc/payments")).toBe("/places/abc/payments");
    expect(safeNextPath("/places?tab=team#top")).toBe("/places?tab=team#top");
    expect(safeNextPath("/")).toBe("/");
  });

  it("refuses empty, relative, absolute and protocol-relative values", () => {
    for (const raw of [null, undefined, "", "places", "https://evil.com", "//evil.com", "javascript:alert(1)"]) {
      expect(safeNextPath(raw)).toBeNull();
    }
  });

  it("refuses tab, newline and carriage return that browsers strip into //host", () => {
    for (const raw of ["/\t/evil.com", "/\n/evil.com", "/\r/evil.com", "/\r\n/evil.com", "/\t\t/evil.com"]) {
      expect(safeNextPath(raw)).toBeNull();
    }
  });

  it("refuses any control character, DEL or backslash anywhere", () => {
    for (const raw of ["/\\evil.com", "/\\/evil.com", "/places\\x", "/a\u0000b", "/a\u001fb", "/a\u007fb", "/places?q=\t"]) {
      expect(safeNextPath(raw)).toBeNull();
    }
  });

  it("refuses the auth routes, also behind dot segments", () => {
    expect(safeNextPath("/auth/post-signin")).toBeNull();
    expect(safeNextPath("/./auth/callback")).toBeNull();
    expect(safeNextPath("/x/../auth/callback")).toBeNull();
    // The cut value is what is judged: a tail past 300 cannot launder it.
    expect(safeNextPath(`/x/../auth/${"a".repeat(300)}/../../places`)).toBeNull();
  });

  it("caps the length at 300", () => {
    expect(safeNextPath(`/${"a".repeat(400)}`)?.length).toBe(300);
  });
});
