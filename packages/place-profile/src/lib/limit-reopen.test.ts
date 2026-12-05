import { describe, expect, it } from "vitest";
import { PLACE_PROFILE_CATALOGS } from "../i18n/catalog";
import { limitReopenLine } from "./limit-reopen";

// MESITA-5896: a `daily_limit` refusal says when buying opens again, from
// its retry_at, in the guest's clock. The window rolls; "tomorrow" alone was
// wrong whenever the slot freed later the same day.

/** A local time on the day `offset` days from 2026-12-05. */
const local = (offset: number, h: number, m = 0) => new Date(2026, 11, 5 + offset, h, m).getTime();
const NOW = local(0, 10, 0);

describe("limitReopenLine", () => {
  it("names the time when a slot frees later today", () => {
    const line = limitReopenLine(new Date(local(0, 16, 5)).toISOString(), NOW, "en");
    expect(line.key).toBe("dailyLimitToday");
    expect(line.values).toEqual({ time: new Date(local(0, 16, 5)).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit" }) });
  });

  it("says tomorrow and the time when it frees tomorrow", () => {
    const line = limitReopenLine(new Date(local(1, 9, 30)).toISOString(), NOW, "en");
    expect(line.key).toBe("dailyLimitTomorrow");
  });

  it("says the date for a window longer than a day", () => {
    expect(limitReopenLine(new Date(local(3, 9)).toISOString(), NOW, "es-MX").key).toBe("dailyLimitOn");
  });

  it("falls back to 'later' with no time, a broken one, or one already past", () => {
    for (const at of [null, undefined, "not a date", new Date(local(0, 9)).toISOString()]) {
      expect(limitReopenLine(at, NOW, "en")).toEqual({ key: "dailyLimit", values: {} });
    }
  });

  it("every line exists in every language, its slots filled, never 'tomorrow' without a time", () => {
    for (const words of Object.values(PLACE_PROFILE_CATALOGS)) {
      expect(words.dailyLimitToday).toContain("{time}");
      expect(words.dailyLimitTomorrow).toContain("{time}");
      expect(words.dailyLimitOn).toContain("{date}");
      expect(/\d/.test(words.dailyLimit)).toBe(false);
    }
    expect(PLACE_PROFILE_CATALOGS.en.dailyLimit).not.toMatch(/tomorrow/i);
  });
});
