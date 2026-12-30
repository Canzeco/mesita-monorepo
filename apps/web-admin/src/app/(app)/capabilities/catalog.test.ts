import { expect, it } from "vitest";
import { changedCapabilities, DEFAULT_CAPABILITIES } from "./catalog";

// A live config save: only what moved is sent, so a save never writes over a
// switch another tab changed.
it("a Capabilities save sends only the switch that moved", () => {
  expect(changedCapabilities({ ...DEFAULT_CAPABILITIES, payments: false }, DEFAULT_CAPABILITIES)).toEqual({ payments: false });
  expect(changedCapabilities(DEFAULT_CAPABILITIES, DEFAULT_CAPABILITIES)).toEqual({});
});
