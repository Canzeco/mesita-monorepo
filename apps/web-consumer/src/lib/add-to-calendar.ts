// Which calendar comes first (MESITA-4355): the device's own. Apple on an
// iPhone, iPad or Mac; Google everywhere else; Outlook always last.
//
// The one-off "Add to your calendar" copies (Google/Outlook prefilled
// events, an Apple .ics) are gone (MESITA-5308): a copy never updates, so a
// table moved from Monday to Friday stayed on Monday. Every calendar now
// subscribes to the guest's feed, which follows each confirm, move and
// cancel on its own.

import type { CalendarKind } from "@/components/shared/calendar-marks";

export function calendarOrder(userAgent: string): CalendarKind[] {
  const apple = /iPhone|iPad|iPod|Macintosh/.test(userAgent) && !/Android/.test(userAgent);
  return apple ? ["apple", "google", "outlook"] : ["google", "apple", "outlook"];
}
