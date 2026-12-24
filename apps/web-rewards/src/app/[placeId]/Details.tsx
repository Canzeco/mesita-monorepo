"use client";

import { type FormEvent, useState } from "react";
import { useT } from "@/i18n/I18nProvider";
import { type Outcome, sendDetails } from "@/lib/api";
import { birthYears, instagramOk, tidyName } from "@/lib/details";
import type { Missing } from "@/lib/enter";

type Field = Missing | "instagram";
const BAD: Record<Field, string> = { first_name: "details.badName", birth_year: "details.badYear", instagram: "details.badInstagram" };

/** What the card still needs, and the one thing it only offers: an Instagram
 *  username. Sending it is the press that gets the card. */
export function Details({ placeId, missing, googleName, onDone }: { placeId: string; missing: Missing[]; googleName: string; onDone: (r: Outcome) => void }) {
  const t = useT();
  const [name, setName] = useState(googleName);
  const [year, setYear] = useState("");
  const [instagram, setInstagram] = useState("");
  const [error, setError] = useState<{ field: Field; line: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const asks = (m: Missing) => missing.includes(m);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFailed(false);
    if (asks("first_name") && !tidyName(name)) return setError({ field: "first_name", line: t("details.needName") });
    if (asks("birth_year") && !year) return setError({ field: "birth_year", line: t("details.pick") });
    if (instagram.trim() && !instagramOk(instagram)) return setError({ field: "instagram", line: t(BAD.instagram) });
    setError(null);
    setBusy(true);
    const r = await sendDetails(placeId, {
      ...(asks("first_name") ? { first_name: tidyName(name) } : {}),
      ...(asks("birth_year") ? { birth_year: Number(year) } : {}),
      ...(instagram.trim() ? { instagram: instagram.trim() } : {}),
    });
    setBusy(false);
    // The session ended: the page signs the guest in again.
    if (r.outcome === "failed" && r.signedIn !== false) return setFailed(true);
    if (r.outcome !== "refused") return onDone(r);
    const field = r.field ?? "birth_year";
    setError({ field, line: t(BAD[field]) });
  }

  const wrong = (field: Field) => (error?.field === field ? { "aria-invalid": true, "aria-describedby": "details-error" } : {});
  return (
    <form className="actions" onSubmit={onSubmit} noValidate>
      <h2>{t("details.title")}</h2>
      {asks("first_name") && (
        <label className="field">
          {t("details.name")}
          <input type="text" autoComplete="given-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} {...wrong("first_name")} />
        </label>
      )}
      {asks("birth_year") && (
        <label className="field">
          {t("details.year")}
          <select autoComplete="bday-year" value={year} onChange={(e) => setYear(e.target.value)} {...wrong("birth_year")}>
            <option value="" disabled>
              {t("details.pick")}
            </option>
            {birthYears().map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      )}
      {asks("birth_year") && <p className="foot">{t("details.age")}</p>}
      <label className="field">
        {t("details.instagram")}
        <input type="text" inputMode="text" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={200} placeholder="@" value={instagram} onChange={(e) => setInstagram(e.target.value)} {...wrong("instagram")} />
      </label>
      <p className="foot">{t("details.instagramSeen")}</p>
      {error && <p id="details-error" className="error" role="alert">{error.line}</p>}
      {failed && <p className="error" role="alert">{t("signIn.unsaved")}</p>}
      <button type="submit" className="go" disabled={busy}>
        {t("button.get")}
      </button>
    </form>
  );
}
