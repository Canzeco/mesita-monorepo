"use client";

// Premier's Upgrades card (MESITA-3103): the plan days running and queued, a
// table from `sm` and one stacked row each below it, so nothing scrolls
// sideways at 375 px.

import type { PlacePremier } from "@/lib/api/premier";
import { PlainCard } from "@/components/place-manage/SettingsRows";
import { useLanguage, useT } from "@/i18n/useT";
import { day } from "@/lib/format";
import { REFILL_ORIGIN } from "@/lib/premier-origin";
import { LEVEL_NAME, levelOf } from "./premier-plans";

export function UpgradesCard({ data, sells }: { data: Pick<PlacePremier, "upgrades">; sells: boolean }) {
  const t = useT();
  const { language } = useLanguage();
  return (
    <PlainCard title="Upgrades">
      {data.upgrades.length > 0 ? (
        <>
          {/* A phone: one stacked row per Upgrade, nothing scrolls sideways. */}
          <ul className="divide-hairline border-hairline divide-y border-t sm:hidden">
            {data.upgrades.map((u) => (
              <li key={`${u.starts_at}-${u.ends_at}-${u.tier}`} className="px-4 py-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{LEVEL_NAME[levelOf(u.tier)]}</span>
                  <span className="text-muted-foreground min-w-0 text-right text-sm">
                    {t(`premier.origin.${u.origin in REFILL_ORIGIN ? u.origin : "mesita"}`)}
                  </span>
                </div>
                <p className="text-muted-foreground mt-0.5 text-sm tabular-nums">
                  {day(u.starts_at, undefined, language)} – {day(u.ends_at, undefined, language)}
                </p>
              </li>
            ))}
          </ul>
          <table className="border-hairline hidden w-full border-collapse border-t text-sm sm:table">
            <thead>
              <tr className="bg-thead text-muted-foreground text-left text-[0.8125rem]">
                <th scope="col" className="px-6 w-1/4 py-3 font-medium">Upgrade</th>
                <th scope="col" className="px-3 w-1/4 py-3 font-medium">From</th>
                <th scope="col" className="px-3 w-1/4 py-3 font-medium">Until</th>
                <th scope="col" className="px-6 w-1/4 py-3 font-medium">From whom</th>
              </tr>
            </thead>
            <tbody className="divide-hairline border-hairline divide-y border-t">
              {data.upgrades.map((u) => (
                <tr key={`${u.starts_at}-${u.ends_at}-${u.tier}`}>
                  <td className="px-6 py-4 font-semibold">{LEVEL_NAME[levelOf(u.tier)]}</td>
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
        </>
      ) : (
        <p className="text-muted-foreground border-hairline border-t px-4 py-4 text-sm sm:px-6">
          {sells ? t("premier.noUpgradeShop") : t("premier.noUpgrade")}
        </p>
      )}
    </PlainCard>
  );
}
