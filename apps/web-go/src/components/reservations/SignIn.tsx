"use client";

import { type ReactNode, useActionState } from "react";
import { checkCode, sendCode } from "@/app/reservations/actions";
import { StepTitle } from "@/components/StepTitle";
import { useT } from "@/i18n/I18nProvider";
import type { GoCountry } from "@/lib/phone-countries";
import { CODE_DIGITS } from "@/lib/refusal";
import { fieldError, Refused } from "./Refused";

/** What the code opens: a request being made at a place, or one made before. */
export type SignInFor = { place: string } | { table: string };

const For = ({ to }: { to: SignInFor }) =>
  "place" in to ? <input type="hidden" name="place" value={to.place} /> : <input type="hidden" name="table" value={to.table} />;

/** Who you are: the phone. Nobody reads "create an account". */
export function Phone({ head, to, countries, country }: { head: ReactNode; to: SignInFor; countries: GoCountry[]; country: string }) {
  const t = useT();
  const [refusal, send, sending] = useActionState(sendCode, null);
  return (
    <section className="step">
      {head}
      <StepTitle>{t("place" in to ? "reservations.phone.title" : "reservations.phone.titleBack")}</StepTitle>
      <p className="soft">{t("place" in to ? "reservations.phone.line" : "reservations.phone.lineBack")}</p>
      <form action={send} className="step">
        <For to={to} />
        <div className="field">
          <label htmlFor="country">{t("signIn.country")}</label>
          <select id="country" name="country" defaultValue={country} autoComplete="country">
            {countries.map((c) => (
              <option key={c.code} value={c.code}>{`${c.name} +${c.dial}`}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="phone">{t("signIn.phoneLabel")}</label>
          <input id="phone" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" maxLength={24} required {...fieldError(refusal, "phone")} />
          <Refused refusal={refusal} pending={sending} field="phone" />
        </div>
        <Refused refusal={refusal} pending={sending} fields={["phone"]} />
        <button type="submit" className="act" disabled={sending}>
          {t(sending ? "reservations.phone.sending" : "reservations.phone.send")}
        </button>
      </form>
      <p className="small">
        {t("reservations.phone.terms")} <a href="https://mesita.ai/terms" target="_blank" rel="noreferrer">{t("reservations.phone.termsLink")}</a> · <a href="https://mesita.ai/privacy" target="_blank" rel="noreferrer">{t("reservations.phone.privacyLink")}</a>
      </p>
    </section>
  );
}

export function Code({ head, to, phone, change }: { head: ReactNode; to: SignInFor; phone: string; change: string }) {
  const t = useT();
  const [refusal, check, checking] = useActionState(checkCode, null);
  return (
    <section className="step">
      {head}
      <StepTitle>{t("reservations.code.title")}</StepTitle>
      <p className="soft">{t("reservations.code.line", { digits: CODE_DIGITS, phone })}</p>
      <form action={check} className="step">
        <For to={to} />
        <div className="field">
          <label htmlFor="code">{t("reservations.code.label")}</label>
          <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]*" maxLength={12} required {...fieldError(refusal, "code")} />
          <Refused refusal={refusal} pending={checking} field="code" />
        </div>
        <Refused refusal={refusal} pending={checking} fields={["code"]} />
        <button type="submit" className="act" disabled={checking}>
          {t(checking ? "reservations.code.checking" : "reservations.code.check")}
        </button>
        <button type="submit" className="quiet" name="again" value="1" formNoValidate disabled={checking}>
          {t("reservations.code.again")}
        </button>
      </form>
      <a className="quiet" href={change}>
        {t("reservations.code.change")}
      </a>
    </section>
  );
}
