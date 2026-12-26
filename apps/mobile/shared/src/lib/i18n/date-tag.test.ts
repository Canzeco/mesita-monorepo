import { dateLocale } from "@/generated/shared/lib/money";

test("a tag that is not BCP-47 reads English instead of throwing (MESITA-5953)", () => {
  expect(dateLocale("not a tag!")).toBe("en-US");
  expect(dateLocale(null)).toBe("en-US");
  expect(dateLocale("en")).toBe("en-US");
  expect(dateLocale("es-MX")).toBe("es-MX");
});
