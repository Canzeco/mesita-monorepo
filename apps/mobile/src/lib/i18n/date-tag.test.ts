import { dateTag } from "./date-tag";

test("a tag that is not BCP-47 reads English instead of throwing (MESITA-5953)", () => {
  expect(dateTag("not a tag!")).toBe("en-US");
  expect(dateTag(null)).toBe("en-US");
  expect(dateTag("en")).toBe("en-US");
  expect(dateTag("es-MX")).toBe("es-MX");
});
