"use client";

import { type ReactNode, useActionState } from "react";
import { requestTable } from "@/app/reservations/actions";
import { StepTitle } from "@/components/StepTitle";
import { useT } from "@/i18n/I18nProvider";
import type { GoPlace } from "@/lib/place";
import { AsPerson } from "./AsPerson";
import { Refused } from "./Refused";

/** The last step: one line to read and one button. Nobody is called before it. */
export function Send({
  head,
  place,
  request,
  when,
  time,
  people,
  tableName,
  person,
  spent,
  test,
}: {
  head: ReactNode;
  place: GoPlace;
  request: string;
  when: string;
  time: string;
  people: number;
  tableName: string;
  person: string;
  /** The month's number of requests, when it is used up. */
  spent: number | null;
  /** Calls are in test mode: a test phone rings, not the restaurant. */
  test: boolean;
}) {
  const t = useT();
  const [refusal, ask, asking] = useActionState(requestTable, null);
  return (
    <section className="step">
      {head}
      <StepTitle>{t("reservations.send.title")}</StepTitle>
      <div className="note">
        <p>
          <strong className="line">{t("reservations.send.line", { when, people: t("reservations.people", { count: people }) })}</strong>
        </p>
        <p className="soft">{t("reservations.send.under", { name: tableName })}</p>
        <a href={`/reservations?place=${place.id}&step=when`}>{t("reservations.send.change")}</a>
      </div>
      <p>{t("reservations.send.calls", { place: place.name })}</p>
      <p className="soft">{t("reservations.send.window", { time })}</p>
      <p className="soft">{t("reservations.send.answer")}</p>
      {test ? (
        <p className="note" role="status">
          {t("reservations.send.test", { place: place.name })}
        </p>
      ) : null}
      {spent === null ? (
        <form action={ask} className="step">
          <input type="hidden" name="place" value={place.id} />
          <input type="hidden" name="request" value={request} />
          <Refused refusal={refusal} pending={asking} />
          <button type="submit" className="act" disabled={asking}>
            {t(asking ? "reservations.send.asking" : "reservations.send.ask")}
          </button>
        </form>
      ) : (
        <p className="note" role="status">
          {t("reservations.send.spent", { count: spent })}
        </p>
      )}
      <AsPerson name={person} to={{ place: place.id }} />
    </section>
  );
}
