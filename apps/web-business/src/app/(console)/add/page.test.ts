import { expect, it, vi } from "vitest";

const redirect = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ redirect }));

import AddPlacePage from "./page";

// Money: a paid add returns from Checkout with its row; dropped, the owner
// paid and their claim never opens (MESITA-6788).
it("keeps Checkout's return when it redirects", async () => {
  await AddPlacePage({ searchParams: Promise.resolve({ place_create: "row-1", cancel: "1" }) });
  expect(redirect).toHaveBeenCalledWith("/places?place_create=row-1&cancel=1#find");
});
