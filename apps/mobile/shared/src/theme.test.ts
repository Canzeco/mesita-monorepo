import { DS } from "@/generated/design-system";
import { radius, type } from "@/theme";

// The phone wears the design system (docs/design/design-system.md, MESITA-7505).

test("every corner is one of the system's", () => {
  const system = new Set(Object.values(DS.radius));
  for (const value of Object.values(radius)) expect(system).toContain(value);
});

test("every role is one of the system's text sizes", () => {
  const system = new Set(Object.values(DS.type).map((style) => style.fontSize));
  for (const role of Object.values(type)) expect(system).toContain(role.fontSize);
});
