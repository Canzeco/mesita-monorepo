import { describe, expect, it } from "vitest";
import { changedCapabilities, coerceCapabilities, DEFAULT_CAPABILITIES } from "./catalog";

// A live config save (MESITA-7740): the Rewards test places go to the server
// whole, so a save that did not touch them must not send them, or it would
// write over a list another tab edited.

const A = "11111111-2222-4333-8444-000000000001";
const B = "11111111-2222-4333-8444-000000000002";
const saved = { ...DEFAULT_CAPABILITIES, rewards_test_places: [A, B] };

describe("what a Capabilities save sends", () => {
  it("a switch alone sends no list", () => {
    expect(changedCapabilities({ ...saved, payments: false }, saved)).toEqual({ payments: false });
  });

  it("a place taken off and put back sends nothing", () => {
    expect(changedCapabilities({ ...saved, rewards_test_places: [B, A] }, saved)).toEqual({});
  });

  it("a changed list goes whole, and an emptied one goes as empty", () => {
    expect(changedCapabilities({ ...saved, rewards_test_places: [A] }, saved)).toEqual({ rewards_test_places: [A] });
    expect(changedCapabilities({ ...saved, rewards_test_places: [] }, saved)).toEqual({ rewards_test_places: [] });
  });

  it("an answer without the list reads as no test places", () => {
    expect(coerceCapabilities({ rewards: true }).rewards_test_places).toEqual([]);
    expect(coerceCapabilities({ rewards_test_places: [A, A, 7] }).rewards_test_places).toEqual([A]);
  });
});
