import { expect, it } from "vitest";
import { changesOf, editId, shownText, type TextRow, withEdit } from "./texts";

const cell = (value: string | null, original = value, savedAt: string | null = null) => ({ value, original, savedAt });
const row: TextRow = { app: "phone", key: "pay.title", en: cell("Pay now", "Pay", "2026-12-18T10:00:00Z"), es: cell("Paga"), ownEnglish: true, englishChanged: true };

// A save writes only what somebody changed, with the stamp the page read.
it("saves the edited boxes only, and a reset as null", () => {
  expect(changesOf([row], {})).toEqual([]);
  expect(changesOf([row], withEdit({}, row, "es-MX", "Paga"))).toEqual([]);
  const edits = withEdit(withEdit({}, row, "en", null), row, "es-MX", "Pagar ya");
  expect(shownText(row, "en", edits)).toBe("Pay");
  expect(changesOf([row], edits)).toEqual([
    { app: "phone", key: "pay.title", language: "en", value: null, savedAt: "2026-12-18T10:00:00Z" },
    { app: "phone", key: "pay.title", language: "es-MX", value: "Pagar ya", savedAt: null },
  ]);
  // Nothing saved yet: a reset only drops the edit.
  expect(withEdit(edits, row, "es-MX", null)).not.toHaveProperty([editId(row, "es-MX")]);
});
