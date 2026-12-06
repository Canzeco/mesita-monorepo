import { beforeEach, describe, expect, it, vi } from "vitest";

// The Business Console's edge wall (MESITA-6021). The SSR client is faked at
// its boundary: a signed-out request has no claims. The (console) layout and
// the business-* EFs are the walls behind it and are not under test here.
const state = vi.hoisted(() => ({ signedIn: false }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({
        data: state.signedIn ? { claims: { sub: "owner-1" } } : null,
      }),
    },
  }),
}));

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "pk_test";

const { NextRequest } = await import("next/server");
const { updateSupabaseSession } = await import("@/lib/supabase/middleware");
const { NEXT_COOKIE } = await import("@/lib/safe-next");

const visit = (path: string) =>
  updateSupabaseSession(new NextRequest(`https://business.mesita.ai${path}`));
const location = (res: Response) => {
  const raw = res.headers.get("location");
  return raw ? new URL(raw) : null;
};

describe("the business edge wall", () => {
  beforeEach(() => {
    state.signedIn = false;
  });

  it.each(["/place/abc", "/place/abc/reviews?tab=new", "/claim"])(
    "%s sends a signed-out visitor to sign-in, keeping ?next= and its cookie",
    async (path) => {
      const res = await visit(path);
      const to = location(res);
      expect(to?.origin).toBe("https://business.mesita.ai");
      expect(to?.pathname).toBe("/");
      expect(to?.searchParams.get("next")).toBe(path);
      expect(res.cookies.get(NEXT_COOKIE)?.value).toBe(path);
    },
  );

  it.each(["/", "/auth/callback?code=abc", "/auth/post-signin", "/api/version"])(
    "%s stays public for a signed-out visitor",
    async (path) => {
      const res = await visit(path);
      expect(location(res)).toBeNull();
    },
  );

  it("a session goes through to a gated page", async () => {
    state.signedIn = true;
    const res = await visit("/place/abc");
    expect(location(res)).toBeNull();
  });

  it("a session on / goes on to post-signin with its own next", async () => {
    state.signedIn = true;
    const to = location(await visit("/?next=%2Fplace%2Fabc"));
    expect(to?.pathname).toBe("/auth/post-signin");
    expect(to?.searchParams.get("next")).toBe("/place/abc");
  });

  it.each(["//evil.example/x", "https://evil.example/", "/auth/callback"])(
    "a session on / drops a foreign next (%s)",
    async (next) => {
      state.signedIn = true;
      const to = location(await visit(`/?next=${encodeURIComponent(next)}`));
      expect(to?.origin).toBe("https://business.mesita.ai");
      expect(to?.pathname).toBe("/auth/post-signin");
      expect(to?.searchParams.get("next")).toBeNull();
    },
  );
});
