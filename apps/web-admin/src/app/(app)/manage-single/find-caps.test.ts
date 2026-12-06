// Single Place › Find reads Discovery › Word by Admin (MESITA-2322).
import { describe, expect, it } from "vitest";
import { DEFAULT_NAME_ADMIN } from "../filters-config/catalog";

describe("Find's caps come from Word by Admin", () => {
  it("defaults are Find's behaviour before the knobs: no Autocomplete, 20 Text Search, catalogue on empty", () => {
    expect(DEFAULT_NAME_ADMIN).toEqual({
      autoCount: 0,
      textCount: 20,
      emptyQuery: true,
    });
  });
});
