import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The admin console's edge wall (MESITA-6021). The SSR client is faked at its
// boundary: a signed-out request has no claims. The (app) layout's
// super_admins check is the second wall and is not under test here.
const state = vi.hoisted(() => ({ signedIn: false }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getClaims: async () => ({
        data: state.signedIn ? { claims: { sub: "operator-1" } } : null,
      }),
    },
  }),
}));

const { NextRequest } = await import("next/server");
const { updateSupabaseSession } = await import("@/lib/supabase/middleware");

const visit = (path: string) =>
  updateSupabaseSession(new NextRequest(`https://admin.mesita.ai${path}`));
const location = (res: Response) => res.headers.get("location");

function setEnv(on: boolean) {
  if (on) {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "pk_test";
  } else {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  }
}

describe("the admin edge wall", () => {
  beforeEach(() => {
    state.signedIn = false;
    setEnv(true);
  });

  it.each(["/manage-multiple", "/payments-config", "/logs?x=1"])(
    "%s sends a signed-out visitor to /, with no query",
    async (path) => {
      const res = await visit(path);
      expect(location(res)).toBe("https://admin.mesita.ai/");
    },
  );

  it("a signed-out /api call gets 401 JSON, never the sign-in page", async () => {
    const res = await visit("/api/bulk-search");
    expect(res.status).toBe(401);
    expect(location(res)).toBeNull();
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(typeof body.error).toBe("string");
  });

  it.each(["/", "/auth/callback?code=abc"])("%s stays public", async (path) => {
    const res = await visit(path);
    expect(location(res)).toBeNull();
    expect(res.status).toBe(200);
  });

  it("a session goes through to a gated page and an /api route", async () => {
    state.signedIn = true;
    for (const path of ["/manage-multiple", "/api/bulk-search"]) {
      const res = await visit(path);
      expect(location(res)).toBeNull();
      expect(res.status).toBe(200);
    }
  });

  describe("without its Supabase env", () => {
    beforeEach(() => {
      setEnv(false);
      vi.spyOn(console, "error").mockImplementation(() => {});
    });
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("refuses a gated page, even with a session the proxy cannot read", async () => {
      state.signedIn = true;
      const res = await visit("/manage-multiple");
      expect(location(res)).toBe("https://admin.mesita.ai/");
    });

    it("answers an /api call 503 JSON", async () => {
      const res = await visit("/api/bulk-search");
      expect(res.status).toBe(503);
      expect((await res.json()).ok).toBe(false);
    });

    it("keeps / and /auth/* open", async () => {
      for (const path of ["/", "/auth/callback"]) {
        const res = await visit(path);
        expect(location(res)).toBeNull();
        expect(res.status).toBe(200);
      }
    });
  });
});
