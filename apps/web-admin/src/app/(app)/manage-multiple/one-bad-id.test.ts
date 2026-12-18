import { expect, it, vi } from "vitest";

// Ten IDs, one Google does not know: the other nine still run (MESITA-7430).
const BAD = "ChIJbad0000000000000";
const { efInvoke } = vi.hoisted(() => ({ efInvoke: vi.fn() }));
vi.mock("@/lib/supabase-ef", () => ({ efInvoke }));

import { runPlaces, runSummary } from "./run-places";

const ids = [...Array.from({ length: 9 }, (_, i) => `ChIJgood00000000000${i}`), BAD];

it.each(["refuses", "throws"])("creates the nine good places when the bad one %s", async (how) => {
  efInvoke.mockImplementation(async (_ef: string, body: { placeId: string }) => {
    if (body.placeId !== BAD) return { ok: true, data: { place: { id: `m-${body.placeId}`, name: "A" } } };
    if (how === "throws") throw new Error("Not found");
    return { ok: false, status: 404, error: "Not found", data: null };
  });
  const rows = await runPlaces("create", ids);
  expect(rows[BAD]).toEqual({ state: "error", error: "Not found" });
  expect(runSummary("create", rows)).toBe("9 places created · 1 failed");
});
