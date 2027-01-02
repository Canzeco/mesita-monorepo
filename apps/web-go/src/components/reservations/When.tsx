"use client";

import { type ReactNode, useActionState, useState } from "react";
import { chooseWhen } from "@/app/reservations/actions";
import { StepTitle } from "@/components/StepTitle";
import { useT } from "@/i18n/I18nProvider";
import { Refused } from "./Refused";

export type DayChoice = { iso: string; weekday: string; day: string; label: string; times: Array<{ time: string; label: string }> };

const PEOPLE = Array.from({ length: 10 }, (_, i) => i + 1);

/** The day kept from before may be off the strip's edge. */
const showChosen = (el: HTMLInputElement | null) => el?.scrollIntoView({ block: "nearest", inline: "center" });

/** Step 1: the place's own days and times, and how many people. */
export function When({ head, placeId, days, chosen }: { head: ReactNode; placeId: string; days: DayChoice[]; chosen: { date: string; time: string; people: number } | null }) {
  const t = useT();
  const [refusal, save, saving] = useActionState(chooseWhen, null);
  const open = (iso: string | undefined) => days.find((d) => d.iso === iso && d.times.length > 0);
  const [date, setDate] = useState((open(chosen?.date) ?? days.find((d) => d.times.length > 0))?.iso ?? "");
  const [time, setTime] = useState(chosen?.time ?? "");
  const [people, setPeople] = useState(chosen?.people ?? 2);
  const day = open(date);

  return (
    <section className="step">
      {head}
      <StepTitle>{t("reservations.when.title")}</StepTitle>
      <p className="soft">{t("reservations.when.free")}</p>
      {day ? (
        <form action={save} className="step">
          <input type="hidden" name="place" value={placeId} />
          <fieldset aria-describedby="date-error">
            <legend>{t("reservations.when.day")}</legend>
            <div className="picks strip">
              {days.map((d) => (
                <label key={d.iso} className="pick">
                  <input ref={d.iso === chosen?.date ? showChosen : undefined} type="radio" name="date" value={d.iso} checked={d.iso === date} disabled={d.times.length === 0} onChange={() => setDate(d.iso)} aria-label={d.times.length === 0 ? t("reservations.when.closedDay", { day: d.label }) : d.label} />
                  <span>
                    <small>{d.weekday}</small>
                    {d.day}
                  </span>
                </label>
              ))}
            </div>
            <Refused refusal={refusal} pending={saving} field="date" />
          </fieldset>
          <fieldset aria-describedby="time-error">
            <legend>{t("reservations.when.time")}</legend>
            <div className="picks">
              {day.times.map((slot) => (
                <label key={slot.time} className="pick">
                  <input type="radio" name="time" value={slot.time} checked={slot.time === time} onChange={() => setTime(slot.time)} required />
                  <span>{slot.label}</span>
                </label>
              ))}
            </div>
            <Refused refusal={refusal} pending={saving} field="time" />
          </fieldset>
          <fieldset aria-describedby="people-error">
            <legend>{t("reservations.when.people")}</legend>
            <div className="picks five">
              {PEOPLE.map((n) => (
                <label key={n} className="pick">
                  <input type="radio" name="people" value={n} checked={n === people} onChange={() => setPeople(n)} />
                  <span>{n}</span>
                </label>
              ))}
            </div>
            <Refused refusal={refusal} pending={saving} field="people" />
          </fieldset>
          <Refused refusal={refusal} pending={saving} fields={["date", "time", "people"]} />
          <button type="submit" className="act" disabled={saving}>
            {t("reservations.continue")}
          </button>
        </form>
      ) : (
        <p className="note" role="status">
          {t("reservations.when.none")}
        </p>
      )}
    </section>
  );
}
