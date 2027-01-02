"use client";

import { forgetMe } from "@/app/reservations/actions";
import { useT } from "@/i18n/I18nProvider";
import type { SignInFor } from "./SignIn";

/** Whose account this is, beside the main button of every signed-in step. */
export function AsPerson({ name, to }: { name: string; to: SignInFor }) {
  const t = useT();
  return (
    <form action={forgetMe} className="as">
      <input type="hidden" name={"place" in to ? "place" : "table"} value={"place" in to ? to.place : to.table} />
      <span className="soft">{t("reservations.as", { name })}</span>
      <button type="submit" className="quiet">
        {t("reservations.notYou")}
      </button>
    </form>
  );
}
