import { describe, expect, it } from "vitest";
import type { PayPlace } from "@/lib/api/wallet";
import { orderPlaces } from "./PayPick";

// The Pay Bill order decides which place a guest pays at (MESITA-5179):
// places with credits first, nearest first among them, the rest unchanged.

function place(id: string, distance_m: number | null, available_cents: number): PayPlace {
  return {
    place_id: id,
    name: id,
    photo: null,
    address: null,
    marks: { tier: null, mesita_pay: false },
    distance_m,
    currency: "mxn",
    available_cents,
    pending_cents: 0,
    test_mode: true,
    paid_recent: null,
  } as PayPlace;
}

const ids = (list: PayPlace[]) => list.map((p) => p.place_id);

describe("orderPlaces, Pay Bill", () => {
  const list = [
    place("near-none", 100, 0),
    place("far-credit", 900, 5000),
    place("mid-none", 500, 0),
    place("near-credit", 300, 100),
  ];

  it("puts credit places first, nearest first, then the rest in distance order", () => {
    expect(ids(orderPlaces(list, true, "pay"))).toEqual(["near-credit", "far-credit", "near-none", "mid-none"]);
  });

  it("orders by name without a location, credits still first", () => {
    expect(ids(orderPlaces(list, false, "pay"))).toEqual(["far-credit", "near-credit", "mid-none", "near-none"]);
  });

  it("leaves Prepay's order alone", () => {
    expect(ids(orderPlaces(list, true, "prepay"))).toEqual(["near-none", "near-credit", "mid-none", "far-credit"]);
  });
});
