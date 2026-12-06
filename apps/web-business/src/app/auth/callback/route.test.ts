import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NEXT_COOKIE } from "@/lib/safe-next";

// The Business OAuth callback: a good code lands on /auth/post-signin. The
// deep link parked in mb_next rides on as `next` only through safeNextPath,
// so a foreign one is dropped, and the cookie is spent either way. A `next`
// in the callback URL itself is never followed. A bad or missing code lands
// on /?error=oauth_failed.
const state = vi.hoisted(() => ({ exchangeError: null as null | Error, codes: [] as string[] }));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabase: async () => ({
    auth: {
      exchangeCodeForSession: async (code: string) => {
        state.codes.push(code);
        return { error: state.exchangeError };
      },
    },
  }),
}));

const { GET } = await import("./route");

const ORIGIN = "https://business.mesita.ai";

const call = (query: string, parked?: string) => {
  const headers = parked === undefined ? undefined : { cookie: `${NEXT_COOKIE}=${encodeURIComponent(parked)}` };
  return GET(new NextRequest(`${ORIGIN}/auth/callback${query}`, { headers }));
};

describe("business auth/callback", () => {
  beforeEach(() => {
    state.exchangeError = null;
    state.codes = [];
  });

  it("exchanges the code and goes on to post-signin", async () => {
    const res = await call("?code=abc");
    expect(state.codes).toEqual(["abc"]);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/auth/post-signin`);
  });

  it("carries a parked same-site link on as next and spends the cookie", async () => {
    const res = await call("?code=abc", "/place/abc");
    expect(res.headers.get("location")).toBe(`${ORIGIN}/auth/post-signin?next=${encodeURIComponent("/place/abc")}`);
    expect(res.headers.get("set-cookie") ?? "").toContain(`${NEXT_COOKIE}=;`);
  });

  it.each(["https://evil.example/", "//evil.example/x", "/\\evil.example"])(
    "drops a foreign parked next (%s)",
    async (next) => {
      const res = await call("?code=abc", next);
      expect(res.headers.get("location")).toBe(`${ORIGIN}/auth/post-signin`);
    },
  );

  it("never follows a next in the callback URL", async () => {
    const res = await call(`?code=abc&next=${encodeURIComponent("https://evil.example/")}`);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/auth/post-signin`);
  });

  it("a failed exchange lands on /?error=oauth_failed", async () => {
    state.exchangeError = new Error("bad code");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call("?code=bad");
    expect(res.headers.get("location")).toBe(`${ORIGIN}/?error=oauth_failed`);
  });

  it("no code never mints a session", async () => {
    const res = await call("");
    expect(state.codes).toEqual([]);
    expect(res.headers.get("location")).toBe(`${ORIGIN}/?error=oauth_failed`);
  });
});
