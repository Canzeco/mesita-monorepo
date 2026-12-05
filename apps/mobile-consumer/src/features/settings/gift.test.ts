import { dateTag, giftWhen } from "./gift";

const at = "2026-12-05T19:30:00.000Z";

test("a tag that is not BCP-47 reads English instead of throwing (MESITA-5953)", () => {
  expect(dateTag("not a tag!")).toBe("en-US");
  expect(dateTag("")).toBe("en-US");
  expect(dateTag(null)).toBe("en-US");
  expect(dateTag("en")).toBe("en-US");
  expect(dateTag("es-MX")).toBe("es-MX");
  expect(() => giftWhen(at, "not a tag!")).not.toThrow();
  expect(giftWhen(at, "not a tag!")).toBe(giftWhen(at, "en"));
  expect(giftWhen("", "es-MX")).toBe("");
});

test("an unparsable date reads empty, never Invalid Date (MESITA-5954)", () => {
  expect(giftWhen("not a date", "es-MX")).toBe("");
});
