// The guest's way in (MESITA-7705): who may start it, what a crafted link can
// do, and that no script can read the session.
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = { exchangeCodeForSession: vi.fn(), signOut: vi.fn(), getSession: vi.fn() };
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => ({ auth }) }));

import { GET as callback } from "@/app/auth/callback/route";
import { POST as join } from "@/app/api/join/route";
import { readCard } from "./card-read";
import { SESSION_COOKIE } from "./supabase/cookies";
import type { ServerSupabase } from "./supabase/server";

const PLACE = "11111111-1111-4111-8111-111111111111";
const SITE = "https://rewards.mesita.ai";
const calls: string[] = [];
/** Each Edge Function's answer, by name. */
let doors: Record<string, [number, object]>;

beforeEach(() => {
  calls.length = 0;
  vi.clearAllMocks();
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
  auth.getSession.mockResolvedValue({ data: { session: { access_token: "t" } } });
  doors = { "consumer-phone-signin": [200, { ok: true }], "consumer-reward-join": [200, { ok: true }] };
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string) => {
    const name = new URL(url).pathname.split("/").pop()!;
    calls.push(name);
    const [status, body] = doors[name];
    return new Response(JSON.stringify(body), { status });
  });
});

async function back(query: string, cookie?: string): Promise<{ to: string; spent: boolean }> {
  const res = await callback(new NextRequest(`${SITE}/auth/callback?${query}`, { headers: cookie ? { cookie: `mr_go=${cookie}` } : {} }));
  return { to: res.headers.get("location")!.replace(SITE, ""), spent: (res.headers.get("set-cookie") ?? "").includes("mr_go=;") };
}

describe("back from Google", () => {
  it("makes the guest's row, then joins the card the press was for, once", async () => {
    expect(await back("code=c", `join.${PLACE}`)).toEqual({ to: `/${PLACE}`, spent: true });
    expect(calls).toEqual(["consumer-phone-signin", "consumer-reward-join"]);
  });

  it("does nothing for a link nobody pressed", async () => {
    expect((await back(`code=c&place=${PLACE}`)).to).toBe("/");
    expect((await back("code=c", "join.https://evil.example")).to).toBe("/");
    expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("connecting Google never joins a card", async () => {
    expect((await back("code=c", `link.${PLACE}`)).to).toBe(`/${PLACE}?note=linked`);
    expect(calls).toEqual([]);
  });

  it("asks what is missing, and never signs a deleted account in", async () => {
    doors["consumer-reward-join"] = [409, { ok: false, code: "profile_needed", missing: ["birth_year"] }];
    expect((await back("code=c", `join.${PLACE}`)).to).toBe(`/${PLACE}?ask=birth_year`);
    doors["consumer-phone-signin"] = [410, { ok: false, code: "account_deleted" }];
    expect((await back("code=c", `join.${PLACE}`)).to).toBe(`/${PLACE}?note=closed`);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });

  it("changing one's mind is no error; a refusal is", async () => {
    expect((await back("error=access_denied", `join.${PLACE}`)).to).toBe(`/${PLACE}`);
    expect((await back("error=server_error", `join.${PLACE}`)).to).toMatch(/\?note=google&ref=[0-9a-f]{8}$/);
  });
});

it("joins only for a press on the site's own page", async () => {
  const post = (origin: string) => join(new Request(`${SITE}/api/join`, { method: "POST", headers: { origin }, body: JSON.stringify({ place: PLACE }) }));
  expect((await post("https://evil.example")).status).toBe(403);
  expect(calls).toEqual([]);
  expect(await (await post(SITE)).json()).toEqual({ outcome: "joined" });
});

it("keeps the session where no script can read it", () => {
  expect(SESSION_COOKIE).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax" });
});

it("a quiet Auth is a failed read, never a signed-out guest", async () => {
  const supabase = (status: number | undefined) => ({ auth: { ...auth, getClaims: async () => ({ data: null, error: { status } }) } }) as unknown as ServerSupabase;
  doors["consumer-reward-card-get"] = [404, { ok: false, code: "no_card" }];
  for (const status of [undefined, 0, 429, 503]) expect(await readCard(supabase(status), PLACE)).toEqual({ read: { kind: "failed" }, signedIn: false });
  expect(await readCard(supabase(400), PLACE)).toEqual({ read: { kind: "none" }, signedIn: false });
});
