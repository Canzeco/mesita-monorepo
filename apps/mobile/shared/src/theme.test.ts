import { radius, text, type } from "@/theme";

test("corners are the web's scale, by the web's names", () => {
  expect(radius).toEqual({ base: 4, sm: 10, md: 12, lg: 14, xl: 18, "2xl": 22, "3xl": 26, panel: 24, full: 9999 });
});

// The Business console's own sizes, which the web writes in place (MESITA-6782).
const consoleOnly = ["bandTitle", "rowText", "rowStrong", "bidClock", "planPrice", "bidFigure"];

// The one header of Pay, Tickets and Reserve (MESITA-6786), and a ticket's value.
const taskOnly = ["taskTitle", "taskLine", "taskAction", "taskClock", "ticketBig"];

// The words inside the drawn Apple Calendar icon (MESITA-7256): part of a picture.
const markOnly = ["calendarWeekday", "calendarDay"];

test("every role is one of the web's text sizes", () => {
  const web = new Set(Object.values(text).map((step) => step.fontSize));
  const phone = Object.entries(type).filter(([name]) => !["hero", "cover", "wordmark", "coverWordmark", "cardAmount", "payTotal", "payHuge", ...consoleOnly, ...taskOnly, ...markOnly].includes(name));
  for (const [, role] of phone) expect(web).toContain(role.fontSize);
});
