import { expect, test } from "vitest";
import { keepSettings, latestSettings, rebase, type RewardSettings } from "./rewards";

// A save must never put back what someone else changed (MESITA-7708).
const at = (o: Partial<RewardSettings>): RewardSettings => ({ saved: true, enabled: true, visits_to_fill: 5, reward_line: "Free coffee", nearby_notice: true, updated_at: "2026-12-23T10:00:00.100001+00:00", ...o });

test("a draft moved onto a colleague's save keeps only what was typed", () => {
  const theirs = at({ reward_line: "Free dessert" });
  expect(rebase({ visits: 8, line: "Free coffee" }, at({}), theirs)).toEqual({ visits: 8, line: "Free dessert" });
  expect(rebase({ visits: 5, line: "Free tea" }, at({}), at({ visits_to_fill: 10 }))).toEqual({ visits: 10, line: "Free tea" });
  expect(rebase({ visits: 5, line: "" }, at({ saved: false, reward_line: null, updated_at: null }), at({ visits_to_fill: 10 }))).toEqual({ visits: 10, line: "Free coffee" });
});

test("a page restored by Back starts from this tab's last save, never from an older one", () => {
  const never = at({ saved: false, updated_at: null });
  expect(latestSettings("a", never)).toBe(never);
  const mine = at({ visits_to_fill: 10 });
  keepSettings("a", mine);
  expect(latestSettings("a", never)).toBe(mine);
  const newer = at({ updated_at: "2026-12-23T11:00:00+00:00" });
  expect(latestSettings("a", newer)).toBe(newer);
  expect(latestSettings("b", never)).toBe(never);
});
