// MESITA-5949: the guest's away read survives a hidden page. iOS Safari can
// drop a plain request made while the page is hidden; a keepalive one is
// sent anyway, so the guest who locks the phone keeps the lock allowance.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { apiPayAway } from "@/lib/api/pay-bill";

const client = (token: string | null) =>
  ({ auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) } }) as unknown as SupabaseClient;

describe("apiPayAway", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "pk");
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("posts the away read as a keepalive request with the session's token", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, away_until: "2026-12-05T12:01:00Z" }), { status: 200 }));
    const r = await apiPayAway(client("tok"), "bill-1");
    expect(r).toEqual({ away_until: "2026-12-05T12:01:00Z" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://project.supabase.co/functions/v1/consumer-pay-code-get?forceFunctionRegion=us-west-2");
    expect(init.keepalive).toBe(true);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok", apikey: "pk" });
    expect(JSON.parse(String(init.body))).toEqual({ away: true, bill_id: "bill-1" });
  });

  it("sends nothing without a session, and never throws", async () => {
    expect(await apiPayAway(client(null), "bill-1")).toEqual({ away_until: null });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockRejectedValue(new TypeError("offline"));
    expect(await apiPayAway(client("tok"), "bill-1")).toEqual({ away_until: null });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: false, code: "gone" }), { status: 404 }));
    expect(await apiPayAway(client("tok"), "bill-1")).toEqual({ away_until: null });
  });
});
