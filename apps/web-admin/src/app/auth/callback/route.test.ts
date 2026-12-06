import { beforeEach, describe, expect, it, vi } from "vitest";

// The admin OAuth callback (MESITA-6021): a good code lands on /, a bad or
// missing one on /?error=oauth_failed, and nothing in the URL steers it
// anywhere else.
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

const call = (query: string) => GET(new Request(`https://admin.mesita.ai/auth/callback${query}`));

describe("admin auth/callback", () => {
  beforeEach(() => {
    state.exchangeError = null;
    state.codes = [];
  });

  it("exchanges the code and lands on /", async () => {
    const res = await call("?code=abc");
    expect(state.codes).toEqual(["abc"]);
    expect(res.headers.get("location")).toBe("https://admin.mesita.ai/");
  });

  it("ignores a foreign next", async () => {
    const res = await call("?code=abc&next=https%3A%2F%2Fevil.example%2F");
    expect(res.headers.get("location")).toBe("https://admin.mesita.ai/");
  });

  it("a failed exchange lands on /?error=oauth_failed", async () => {
    state.exchangeError = new Error("bad code");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await call("?code=bad");
    expect(res.headers.get("location")).toBe("https://admin.mesita.ai/?error=oauth_failed");
  });

  it("no code never mints a session", async () => {
    const res = await call("");
    expect(state.codes).toEqual([]);
    expect(res.headers.get("location")).toBe("https://admin.mesita.ai/?error=oauth_failed");
  });
});
