"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useActionState, useEffect, useState } from "react";
import { answerChange, cancelTable, takeOffer } from "@/app/reservations/actions";
import { StepTitle } from "@/components/StepTitle";
import { useT } from "@/i18n/I18nProvider";
import { GUIDE_URL } from "@/lib/doors";
import type { Table } from "@/lib/table";
import { AsPerson } from "./AsPerson";
import { Refused } from "./Refused";

const REFRESH_MS = 10_000;

/** Every line the server worded in the place's clock and the page's language. */
export type TableLines = { when: string; offers: Array<{ value: string; label: string; note: string | null }>; until: string | null; change: string | null };

/** The request's page: one headline a state, and one thing to do. Only a
 *  table the place agreed to looks like one. */
export function Status({ head, table, lines, person }: { head: ReactNode; table: Table; lines: TableLines; person: string }) {
  const t = useT();
  const { kind } = table;
  const waiting = kind === "sent" || kind === "calling";
  const agreed = kind === "held" || kind === "change";
  useRefresh(waiting || kind === "offer" || agreed, waiting ? REFRESH_MS : REFRESH_MS * 3);

  return (
    <section className="step">
      {head}
      <div role="status" className={agreed ? "state held" : "state"}>
        {/* Keyed, so a new state's headline takes the focus. */}
        <StepTitle key={kind}>{t(`reservations.state.${kind}.title`)}</StepTitle>
        <p>{table.note ? t(`reservations.note.${table.note.key}`, table.note.values ?? {}) : t(`reservations.state.${kind}.line`)}</p>
      </div>
      <div>
        <p>
          <strong className="line">{t("reservations.send.line", { when: lines.when, people: t("reservations.people", { count: table.people }) })}</strong>
        </p>
        {table.name ? <p className="soft">{t("reservations.send.under", { name: table.name })}</p> : null}
        {table.reference ? <p className="small">{t("reservations.reference", { code: table.reference.replace(/^(\d{4})(\d{4})$/, "$1 $2") })}</p> : null}
      </div>

      {waiting ? <p className="soft">{t("reservations.keepPage")}</p> : null}
      {kind === "offer" ? <Offers table={table} lines={lines} /> : null}
      {kind === "change" ? <Change table={table} line={lines.change} /> : null}
      {kind === "held" ? (
        <>
          <a className="act" href={`/reservations/${table.id}/calendar`}>
            {t("reservations.addToCalendar")}
          </a>
          <p className="small">{t("reservations.move")}</p>
        </>
      ) : null}
      {table.askAgain && table.placeId ? (
        <a className="act" href={`/reservations?place=${table.placeId}`}>
          {t("reservations.another")}
        </a>
      ) : !table.cancellable && !agreed ? (
        <a className="act" href={GUIDE_URL}>
          {t("door.openGuide")}
        </a>
      ) : null}
      {table.cancellable ? <Cancel id={table.id} held={agreed} /> : null}
      <AsPerson name={person} to={{ table: table.id }} />
    </section>
  );
}

/** Reads the page again while it can still change and someone is looking. */
function useRefresh(on: boolean, everyMs: number) {
  const router = useRouter();
  useEffect(() => {
    if (!on) return;
    const again = () => document.visibilityState === "visible" && router.refresh();
    const timer = window.setInterval(again, everyMs);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [on, everyMs, router]);
}

function Offers({ table, lines }: { table: Table; lines: TableLines }) {
  const t = useT();
  const [refusal, take, taking] = useActionState(takeOffer, null);
  return (
    <form action={take} className="step">
      <input type="hidden" name="table" value={table.id} />
      <fieldset aria-describedby="offer-error">
        <legend>{t("reservations.offer.pick")}</legend>
        <div className="picks one">
          {lines.offers.map((o, i) => (
            <label key={o.value} className="pick">
              <input type="radio" name="offer" value={o.value} defaultChecked={i === 0} required />
              <span>
                {o.label}
                {o.note ? <small>{o.note}</small> : null}
              </span>
            </label>
          ))}
        </div>
        <Refused refusal={refusal} pending={taking} field="offer" />
      </fieldset>
      {lines.until ? <p className="soft">{t("reservations.offer.until", { when: lines.until })}</p> : null}
      <Refused refusal={refusal} pending={taking} fields={["offer"]} />
      <button type="submit" className="act" disabled={taking}>
        {t("reservations.offer.take")}
      </button>
    </form>
  );
}

function Change({ table, line }: { table: Table; line: string | null }) {
  const t = useT();
  const [refusal, answer, answering] = useActionState(answerChange, null);
  return (
    <form action={answer} className="step">
      <input type="hidden" name="table" value={table.id} />
      <p className="note">{t("reservations.change.line", { change: t("reservations.send.line", { when: line, people: t("reservations.people", { count: table.change?.people ?? table.people }) }) })}</p>
      <Refused refusal={refusal} pending={answering} />
      <button type="submit" className="act" name="answer" value="accept" disabled={answering}>
        {t("reservations.change.accept")}
      </button>
      <button type="submit" className="quiet" name="answer" value="decline" disabled={answering}>
        {t("reservations.change.keep")}
      </button>
    </form>
  );
}

/** Calling it off takes two presses: nothing brings a table back. */
function Cancel({ id, held }: { id: string; held: boolean }) {
  const t = useT();
  const [refusal, cancel, cancelling] = useActionState(cancelTable, null);
  const [sure, setSure] = useState(false);
  if (!sure) {
    return (
      <button type="button" className="quiet" onClick={() => setSure(true)}>
        {t(held ? "reservations.cancel.table" : "reservations.cancel.request")}
      </button>
    );
  }
  return (
    <form action={cancel} className="note step">
      <input type="hidden" name="table" value={id} />
      <p>{t(held ? "reservations.cancel.sureTable" : "reservations.cancel.sureRequest")}</p>
      <Refused refusal={refusal} pending={cancelling} />
      <button type="submit" className="act grey" disabled={cancelling}>
        {t("reservations.cancel.yes")}
      </button>
      <button type="button" className="quiet" onClick={() => setSure(false)}>
        {t("reservations.cancel.no")}
      </button>
    </form>
  );
}
