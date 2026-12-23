"use client";

// Rewards › QR (MESITA-7708): the sheet a place prints for its counter, in
// English or Spanish. The server draws it (business-rewards-sheet-get) and it
// says neither the number of visits nor the reward, so the paper stays right
// when they change.

import Link from "next/link";
import { useState } from "react";
import { Card, CARD_TITLE_CLASS, LoadFailed, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import type { Result } from "@/lib/api/core";
import { getRewardSheet } from "@/lib/api/rewards";
import { attempt } from "@/lib/attempt";
import { latestSettings, rewardsError, type RewardSettings, type RewardSheet, type SheetLanguage } from "@/lib/rewards";
import { rewardsHref } from "@/lib/routes";
import { onRovingKey } from "@/lib/roving-radio";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

const LANGUAGES = ["en", "es"] as const;
const LANGUAGE_NAME: Record<SheetLanguage, string> = { en: "English", es: "Español" };

export function QrSheet({ placeId, name, settings, first, language }: { placeId: string; name: string; settings: RewardSettings; first: Result<RewardSheet>; language: SheetLanguage }) {
  const t = useT();
  const [on] = useState(() => latestSettings(placeId, settings).enabled);
  const [sheet, setSheet] = useState(first.ok ? { language, data: first.data } : null);
  const [picked, setPicked] = useState<SheetLanguage>(language);
  const [error, setError] = useState<string | null>(first.ok ? null : rewardsError(t, first.code));
  const [busy, setBusy] = useState(false);

  /** The sheet in the picked language: the one in hand, or a new read. */
  async function read(): Promise<RewardSheet | null> {
    if (sheet?.language === picked) return sheet.data;
    const r = await attempt(getRewardSheet(placeId, picked));
    if (r.ok) {
      setSheet({ language: picked, data: r.data });
      return r.data;
    }
    setError(rewardsError(t, r.code));
    return null;
  }
  async function run(save: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const data = await read();
    if (data && save) download(data);
    setBusy(false);
  }

  if (!sheet) return <LoadFailed title={t("rewards.sheetError")} message={error} onRetry={() => run(false)} />;
  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {on ? null : (
        <div className="bg-status-amber text-status-amber-foreground rounded-ds-lg p-ds-lg gap-ds-md flex flex-wrap items-center justify-between">
          <p className="text-ds-subhead min-w-0 flex-[1_1_14rem]">{t("rewards.sheetOff")}</p>
          <Link href={rewardsHref(placeId, "card")} className={cn(QUIET_PILL_CLASS, "bg-ds-paper")}>
            {t("rewards.label.card")}
          </Link>
        </div>
      )}
      <Card>
        <div className="@container">
          <div className="gap-ds-2xl grid grid-cols-1 items-start @2xl:grid-cols-[auto_minmax(0,1fr)] @2xl:gap-ds-3xl">
            <div className="border-ds-separator rounded-ds-xl p-ds-xl mx-auto w-full max-w-70 border">
              {/* The server's own QR, as an image: no markup of it runs here. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(sheet.data.svg)}`} alt={t("rewards.qrAlt", { name })} className="aspect-square w-full" />
              <p className="text-ds-headline mt-ds-md text-center font-semibold break-words">{name}</p>
            </div>
            <div className="min-w-0">
              <h2 className={CARD_TITLE_CLASS}>{t("rewards.sheetTitle")}</h2>
              <p className="text-ds-muted text-ds-subhead mt-ds-xs">{t("rewards.sheetSub")}</p>
              <p id="sheet-language" className="text-ds-headline mt-ds-xl font-semibold">{t("rewards.sheetLanguage")}</p>
              {/* The system's SegmentedControl. */}
              <div role="radiogroup" aria-labelledby="sheet-language" className="bg-ds-fill rounded-ds-md mt-ds-md p-ds-xs grid max-w-xs grid-cols-2" onKeyDown={(e) => onRovingKey(e, LANGUAGES, picked, setPicked)}>
                {LANGUAGES.map((l) => (
                  <button
                    key={l}
                    type="button"
                    role="radio"
                    aria-checked={picked === l}
                    tabIndex={picked === l ? 0 : -1}
                    onClick={() => setPicked(l)}
                    className={cn("text-ds-subhead rounded-ds-sm min-h-11 font-semibold", picked === l ? "bg-ds-paper shadow-ds-segment" : "hover:bg-ds-fill-strong", FOCUS_RING_CLASS)}
                  >
                    {LANGUAGE_NAME[l]}
                  </button>
                ))}
              </div>
              <ul className="text-ds-subhead mt-ds-xl gap-ds-sm pl-ds-xl flex list-disc flex-col">
                <li>{t("rewards.sheetSize")}</li>
                <li>{t("rewards.sheetScan")}</li>
              </ul>
              {error ? <p role="alert" className={cn(ERROR_BOX_CLASS, "text-ds-subhead mt-ds-lg")}>{error}</p> : null}
              <div className="gap-ds-md mt-ds-xl flex flex-wrap">
                <button
                  type="button"
                  onClick={() => run(true)}
                  disabled={busy}
                  aria-busy={busy}
                  className={cn("bg-ds-tint text-ds-on-tint h-ds-size-button rounded-ds-full px-ds-2xl text-ds-headline inline-flex items-center justify-center font-semibold transition hover:opacity-90 disabled:opacity-ds-disabled max-sm:w-full", FOCUS_RING_CLASS)}
                >
                  {t("rewards.label.download")}
                </button>
                {on ? (
                  <a href={sheet.data.card_url} target="_blank" rel="noreferrer" className={cn(QUIET_PILL_CLASS, "h-ds-size-button max-sm:w-full")}>
                    {t("rewards.label.openGuest")}
                  </a>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

function download({ pdf, file_name }: RewardSheet) {
  const bytes = Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = file_name;
  a.click();
  // The browser has taken the file by then; a sooner revoke stops Safari's.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
