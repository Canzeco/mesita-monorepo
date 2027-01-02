"use client";

import { useT } from "@/i18n/I18nProvider";
import type { Refusal } from "@/lib/refusal";

/** Why the form did not go on, read aloud. With `field` it is that field's
 *  own error, tied to it by `<field>-error`; without, every other refusal. */
export function Refused({ refusal, pending, field, fields = [] }: { refusal: Refusal; pending: boolean; field?: string; fields?: readonly string[] }) {
  const t = useT();
  const mine = refusal && !pending && (field ? refusal.field === field : !refusal.field || !fields.includes(refusal.field));
  return (
    <div role="alert" id={field ? `${field}-error` : undefined}>
      {mine ? (
        <p className={field ? "wrong" : "note"}>
          {t(refusal.key, { defaultValue: refusal.fallback, ...refusal.values })}
          {refusal.link ? (
            <>
              {" "}
              <a href={refusal.link}>{t("reservations.seeRequest")}</a>
            </>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/** What ties a field to its error. */
export const fieldError = (refusal: Refusal, field: string) =>
  refusal?.field === field ? { "aria-invalid": true, "aria-describedby": `${field}-error` } : {};
