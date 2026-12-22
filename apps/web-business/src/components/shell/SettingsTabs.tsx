"use client";

// Settings' sub-pages (MESITA-7660, Pato 2026-12-22): Team · Place, the row
// of pills Commerce has, below `md` the same black select. Place is its
// owner's page, so anyone else has one page and no row.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { SETTINGS_VIEWS, settingsHref, type SettingsView } from "@/lib/routes";
import { PILL_ROW_CLASS, PillSelect } from "./PerformanceTabs";
import { pillClass } from "@/lib/ui-classes";
import { useT } from "@/i18n/useT";
import { word } from "@/i18n/word";

const LABEL: Record<SettingsView, string> = { get team() { return word("tabs.label.team"); }, get place() { return word("common.label.place"); } };

export function SettingsTabs({ placeId, view }: { placeId: string; view: SettingsView }) {
  const t = useT();
  const router = useRouter();
  return (
    <div className="flex">
      <nav aria-label={t("profile.label.settings")} className={PILL_ROW_CLASS}>
        {SETTINGS_VIEWS.map((k) => (
          <Link key={k} href={settingsHref(placeId, k)} aria-current={k === view ? "page" : undefined} className={pillClass(k === view)}>
            {LABEL[k]}
          </Link>
        ))}
      </nav>
      <PillSelect
        dark
        label={t("tabs.label.settingsPage")}
        className="min-w-0 flex-1 md:hidden"
        value={view}
        options={SETTINGS_VIEWS.map((k) => [k, LABEL[k]])}
        onPick={(k) => router.push(settingsHref(placeId, k))}
      />
    </div>
  );
}
