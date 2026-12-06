import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The Business OAuth callback (MESITA-6021): a good code lands on
// /auth/post-signin, which reads the parked next through safeNextPath; the
// callback itself never follows a next from its URL, so a foreign one is
// dropped. A bad or missing code lands on /?error=oauth_failed.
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

const call = (query: string) => GET(new NextRequest(`https://business.mesita.ai/auth/callback${query}`));

describe("business auth/callback", () => {
  beforeEach(() => {
    state.exchangeError = null;
    state.codes = [];
  });

  it("exchanges the code and goes on to post-signin", async () => {
    const res = await call("?code=abc");
    expect(state.codes).toEqual(["abc"]);
    expect(res.headers.get("location")).toBe("https://business.mesita.ai/auth/post-signin");
  });

  it.each(["https://evil.example/", "//evil.example/x", "/\\evil.example"])(
    "drops a foreign next (%s)",
    async (next) => {
      const res = await call(`?code=abc&next=${encodeURIComponent(next)}`);
      expect(res.headers.get("location")).toBe("https://business.mesita.ai/auth/post-signin");
    },
  );

  it("a failed exchange lands on /?error=oauth_failed", async () => {
    state.exchangeError = new Error("bad code");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call("?code=bad");
    expect(res.headers.get("location")).toBe("https://business.mesita.ai/?error=oauth_failed");
  });

  it("no code never mints a session", async () => {
    const res = await call("");
    expect(state.codes).toEqual([]);
    expect(res.headers.get("location")).toBe("https://business.mesita.ai/?error=oauth_failed");
  });
});
