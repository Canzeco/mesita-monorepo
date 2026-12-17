import { beforeEach, describe, expect, it, vi } from "vitest";

// A BAD OR GONE PLACE ADDRESS NEVER CRASHES (MESITA-6437, the MVP rule's
// "crash a build cannot catch"): an empty, reserved, "%zz" or unknown id, and
// a consumer-place-get 404, each end in a redirect Home or null, never a
// throw that becomes a 500.

const invoke = vi.fn();

vi.mock("@/lib/supabase/server", () => ({ serverSupabase: () => ({}) }));
vi.mock("@/lib/api/_invoke", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/lib/api/_invoke")>();
  return { ...real, invokeEF: (...args: unknown[]) => invoke(...args) };
});
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));

const { EFError } = await import("@/lib/api/_invoke");
const { loadPlaceOrLeave, readPlaceRecordOnce } = await import("@/lib/load-place");

/** Where loadPlaceOrLeave sent the visitor, or the error it threw. */
async function leaves(id: string): Promise<string> {
  try {
    await loadPlaceOrLeave(id);
  } catch (err) {
    const to = (err as { to?: string }).to;
    if (typeof to === "string") return to;
    throw err;
  }
  throw new Error(`no redirect for ${JSON.stringify(id)}`);
}

beforeEach(() => {
  invoke.mockReset();
  invoke.mockRejectedValue(new EFError("That place isn't available", { fn: "consumer-place-get", status: 404 }));
});

describe("a place address that names no place", () => {
  it.each(["", "   ", "search", "Place", "google"])("%j goes to Discover without a read", async (id) => {
    expect(await leaves(id)).toBe("/discover");
    expect(await readPlaceRecordOnce(id)).toBeNull();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('"%zz" (a stray percent) is read as text and goes to Discover with the notice', async () => {
    expect(await leaves("%zz")).toBe("/discover?gone=%25zz");
    expect(await readPlaceRecordOnce("%zz")).toBeNull();
  });

  it("an unknown id (the function's 404) goes to Discover with the notice", async () => {
    expect(await leaves("no-such-place")).toBe("/discover?gone=no-such-place");
    expect(await readPlaceRecordOnce("no-such-place")).toBeNull();
    expect(invoke).toHaveBeenCalledWith({}, "consumer-place-get", { id: "no-such-place" }, "Place not found");
  });

  it("any other failure is not a gone place: it reaches the error screen", async () => {
    invoke.mockRejectedValue(new EFError("boom", { fn: "consumer-place-get", status: 500 }));
    await expect(readPlaceRecordOnce("a-500-place")).rejects.toThrow("boom");
  });
});
