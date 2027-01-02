"use client";

import { type ReactNode, useActionState } from "react";
import { chooseName } from "@/app/reservations/actions";
import { StepTitle } from "@/components/StepTitle";
import { useT } from "@/i18n/I18nProvider";
import { fieldError, Refused } from "./Refused";

/** Step 2: the name the table is under. The server needs both. */
export function Name({ head, placeId, first, last }: { head: ReactNode; placeId: string; first: string; last: string }) {
  const t = useT();
  const [refusal, save, saving] = useActionState(chooseName, null);
  return (
    <section className="step">
      {head}
      <StepTitle>{t("reservations.name.title")}</StepTitle>
      <form action={save} className="step">
        <input type="hidden" name="place" value={placeId} />
        <div className="field">
          <label htmlFor="first">{t("reservations.name.first")}</label>
          <input id="first" name="first" defaultValue={first} autoComplete="given-name" maxLength={60} required {...fieldError(refusal, "first")} />
          <Refused refusal={refusal} pending={saving} field="first" />
        </div>
        <div className="field">
          <label htmlFor="last">{t("reservations.name.last")}</label>
          <input id="last" name="last" defaultValue={last} autoComplete="family-name" maxLength={60} required {...fieldError(refusal, "last")} />
          <Refused refusal={refusal} pending={saving} field="last" />
        </div>
        <Refused refusal={refusal} pending={saving} fields={["first", "last"]} />
        <button type="submit" className="act" disabled={saving}>
          {t("reservations.continue")}
        </button>
      </form>
    </section>
  );
}
