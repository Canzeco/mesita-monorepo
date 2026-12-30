import { expect, it } from "vitest";
import { paidAnswer } from "./build-wait";

// Money (MESITA-8142): a payment that came back, or never arrived, must never
// be told as a place that was added.
const place = { id: "p1", slug: "kali" };

it.each(["refunded", "refund_pending", "expired", "disputed"] as const)(
  "a %s payment fails, even with a place on its row",
  (status) => {
    expect(paidAnswer({ status, name: "Kali", place })).toEqual({
      name: "Kali",
      state: "failed",
    });
  },
);

it("only a created place that is not building is ready", () => {
  const state = (pay: Parameters<typeof paidAnswer>[0]) =>
    paidAnswer(pay).state;
  expect(state({ status: "created", name: null, place })).toBe("ready");
  expect(
    state({
      status: "created",
      name: null,
      place: { ...place, building: true },
    }),
  ).toBe("adding");
  expect(state({ status: "created", name: null, place: null })).toBe("adding");
  for (const status of ["open", "paid", "creating"] as const)
    expect(state({ status, name: null, place: null })).toBe("adding");
});
