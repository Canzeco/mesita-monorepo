"use client";

// Profile › Hours (MESITA-7019 split it out of PlaceSection.tsx).

import type { TFunction } from "i18next";
import { INPUT_BASE } from "@/components/ui/manage";
import { Switch } from "@/components/ui/config";
import { cn } from "@/lib/utils";
import { PlainCard } from "../SettingsRows";
import { useT } from "@/i18n/useT";
import { DAYS, type Day, type DayHours, type Form, weekdayName } from "./profile-form";

/** A day's row: day · times · switch; on a phone the times drop under. */
const HOURS_ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-2 px-4 sm:px-6 md:grid-cols-[11rem_minmax(0,1fr)_4rem]";

/** THE TIMEZONE UNDER HOURS (Pato, MESITA-3437: "in business profile mention
 *  timezone too"): the times are the place's local times, so the card says
 *  which zone, "America/Monterrey (CST)". No zone, no line: "When this place
 *  opens" is the header's, under the sub-page bar (MESITA-7690). In the
 *  console's language (MESITA-5955); the zone's short name stays the
 *  runtime's English abbreviation, as the zone id does. */
function hoursSubtitle(timezone: string | null, t: TFunction): string | undefined {
  if (!timezone) return undefined;
  let short = "";
  try {
    short =
      new Intl.DateTimeFormat("en-US", { timeZone: timezone, timeZoneName: "short" })
        .formatToParts(new Date())
        .find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return undefined;
  }
  return t("profile.hoursSubtitleZone", { zone: `${timezone.replace(/_/g, " ")}${short ? ` (${short})` : ""}` });
}

export function ProfileHoursCard({
  timezone,
  form,
  setDay,
  anyPending,
}: {
  timezone: string | null;
  form: Form;
  setDay: (d: Day, patch: Partial<DayHours>) => void;
  anyPending: boolean;
}) {
  const t = useT();
  return (
    <PlainCard title={t("profile.label.hours")} sub={hoursSubtitle(timezone, t)}>
      <div aria-hidden className={cn(HOURS_ROW, "bg-thead border-hairline text-muted-foreground hidden border-t py-3 text-ds-footnote font-medium md:grid")}>
        <span>{t("profile.label.day")}</span>
        <span className="grid grid-cols-2 gap-3">
          <span>{t("profile.label.opens")}</span>
          <span>{t("profile.label.closes")}</span>
        </span>
        <span className="text-right">{t("common.label.open")}</span>
      </div>
      <div className="divide-hairline border-hairline divide-y border-t">
        {DAYS.map((d) => {
          const h = form.hours[d];
          const ranges = [{ open: h.open, close: h.close }, ...h.more];
          const setRange = (i: number, patch: Partial<{ open: string; close: string }>) =>
            i === 0 ? setDay(d, patch) : setDay(d, { more: h.more.map((x, j) => (j === i - 1 ? { ...x, ...patch } : x)) });
          return (
            <div key={d} className={cn(HOURS_ROW, "py-4")}>
              <span className="text-ds-subhead font-semibold">{weekdayName(d, "en")}</span>
              <span className="col-span-2 row-start-2 flex flex-col gap-2 md:col-span-1 md:row-start-auto">
                {h.closed ? (
                  <span className="text-muted-foreground flex h-10 items-center text-ds-subhead">{t("profile.label.closed")}</span>
                ) : (
                  ranges.map((r, i) => (
                    <span key={i} className="grid grid-cols-2 gap-3">
                      {(["open", "close"] as const).map((end) => (
                        <span key={end} className="flex min-w-0 items-center gap-2">
                          <input
                            type="time"
                            value={r[end]}
                            disabled={anyPending}
                            aria-label={`${d} ${end === "open" ? "opens" : "closes"}${i > 0 ? `, shift ${i + 1}` : ""}`}
                            onChange={(e) => setRange(i, { [end]: e.target.value })}
                            className={INPUT_BASE + " h-10 max-w-40 px-3 tabular-nums"}
                          />
                          {i > 0 && end === "close" ? (
                            <button
                              type="button"
                              disabled={anyPending}
                              aria-label={t("profile.label.removeShift", { day: d, number: i + 1 })}
                              onClick={() => setDay(d, { more: h.more.filter((_, j) => j !== i - 1) })}
                              className="text-muted-foreground hover:text-foreground text-ds-caption-1 font-medium disabled:opacity-50"
                            >
                              {t("profile.label.remove")}
                            </button>
                          ) : null}
                        </span>
                      ))}
                    </span>
                  ))
                )}
              </span>
              <span className="col-start-2 row-start-1 flex justify-end md:col-start-auto md:row-start-auto">
                <Switch
                  on={!h.closed}
                  pending={anyPending}
                  label={`${weekdayName(d, "en")} open`}
                  // Re-enabling a day must never surface empty --:-- inputs:
                  // seed the 9-to-9 default when no range was kept around.
                  onClick={() =>
                    setDay(d, h.closed ? { closed: false, open: h.open || "09:00", close: h.close || "21:00" } : { closed: true })
                  }
                />
              </span>
            </div>
          );
        })}
      </div>
    </PlainCard>
  );
}
