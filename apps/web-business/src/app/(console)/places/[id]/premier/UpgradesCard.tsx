"use client";

// Premier's Upgrades card (MESITA-3103): the plan days running and queued, a
// table from `sm` and one stacked row each below it, so nothing scrolls
// sideways at 375 px. With none, the page draws no card (MESITA-7106).

import type { PlacePremier } from "@/lib/api/premier";
import { PlainCard } from "@/components/place-manage/SettingsRows";
import { useLanguage, useT } from "@/i18n/useT";
import { day } from "@/lib/format";
import { REFILL_ORIGIN } from "@/lib/premier-origin";
import { levelName, levelOf } from "./premier-plans";

export function UpgradesCard({ data }: { data: Pick<PlacePremier, "upgrades"> }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <PlainCard title={t("premier.label.upgrades")}>
      {/* A phone: one stacked row per Upgrade, nothing scrolls sideways. */}
      <ul className="divide-hairline border-hairline divide-y border-t sm:hidden">
        {data.upgrades.map((u) => (
          <li key={`${u.starts_at}-${u.ends_at}-${u.tier}`} className="px-4 py-4">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">{levelName(levelOf(u.tier))}</span>
              <span className="text-muted-foreground min-w-0 text-right text-ds-subhead">
                {t(`premier.origin.${u.origin in REFILL_ORIGIN ? u.origin : "mesita"}`)}
              </span>
            </div>
            <p className="text-muted-foreground mt-0.5 text-ds-subhead tabular-nums">
              {day(u.starts_at, undefined, language)} – {day(u.ends_at, undefined, language)}
            </p>
          </li>
        ))}
      </ul>
      <table className="border-hairline hidden w-full border-collapse border-t text-ds-subhead sm:table">
        <thead>
          <tr className="bg-thead text-muted-foreground text-left text-ds-footnote">
            <th scope="col" className="px-6 w-1/4 py-3 font-medium">{t("premier.label.upgrade")}</th>
            <th scope="col" className="px-3 w-1/4 py-3 font-medium">{t("premier.label.from")}</th>
            <th scope="col" className="px-3 w-1/4 py-3 font-medium">{t("premier.label.until")}</th>
            <th scope="col" className="px-6 w-1/4 py-3 font-medium">{t("premier.label.fromWhom")}</th>
          </tr>
        </thead>
        <tbody className="divide-hairline border-hairline divide-y border-t">
          {data.upgrades.map((u) => (
            <tr key={`${u.starts_at}-${u.ends_at}-${u.tier}`}>
              <td className="px-6 py-4 font-semibold">{levelName(levelOf(u.tier))}</td>
              <td className="px-3 py-4 tabular-nums">{day(u.starts_at, undefined, language)}</td>
              <td className="px-3 py-4 tabular-nums">{day(u.ends_at, undefined, language)}</td>
              <td className="px-6 py-4">
                {/* The read tells the owner's purchase from a guest's (MESITA-5893). */}
                {t(`premier.origin.${u.origin in REFILL_ORIGIN ? u.origin : "mesita"}`)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </PlainCard>
  );
}
