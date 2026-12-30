"use client";

// Partner › QR (MESITA-8190; Loyalty's until then): the sheet a place prints
// for its counter, in English or Spanish. The QR holds the place's short
// address, `placeCodeUrl`; the paper names no price, bonus or reward, so it
// stays right when they change. The browser draws the PDF.

import { useState } from "react";
import { Card, CARD_TITLE_CLASS, QUIET_PILL_CLASS } from "@/components/shell/Page";
import { useT } from "@/i18n/useT";
import type { SheetLanguage } from "@/lib/place-sheet";
import { onRovingKey } from "@/lib/roving-radio";
import { ERROR_BOX_CLASS, FOCUS_RING_CLASS } from "@/lib/ui-classes";
import { cn } from "@/lib/utils";

const LANGUAGES = ["en", "es"] as const;
const LANGUAGE_NAME: Record<SheetLanguage, string> = { en: "English", es: "Español" };

export function PlaceSheet({ url, svg, name, language }: { url: string; /** The QR, drawn on the server by lib/place-qr. */ svg: string; name: string; language: SheetLanguage }) {
  const t = useT();
  const [picked, setPicked] = useState<SheetLanguage>(language);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function download() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const { sheetPdf } = await import("@/lib/place-sheet");
      save(await sheetPdf({ name, url, language: picked }), `mesita-qr-${picked}.pdf`);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  }

  return (
    <Card>
      <div className="@container">
        <div className="gap-ds-2xl grid grid-cols-1 items-start @2xl:grid-cols-[auto_minmax(0,1fr)] @2xl:gap-ds-3xl">
          <div className="border-ds-separator rounded-ds-xl p-ds-xl mx-auto w-full max-w-70 border">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt={t("commerce.sheet.alt", { name })} className="aspect-square w-full" />
            <p className="text-ds-headline mt-ds-md text-center font-semibold break-words">{name}</p>
          </div>
          <div className="min-w-0">
            <h2 className={CARD_TITLE_CLASS}>{t("commerce.sheet.title")}</h2>
            <p className="text-ds-muted text-ds-subhead mt-ds-xs">{t("commerce.sheet.sub")}</p>
            <p id="sheet-language" className="text-ds-headline mt-ds-xl font-semibold">{t("commerce.sheet.language")}</p>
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
              <li>{t("commerce.sheet.size")}</li>
              <li>{t("commerce.sheet.scan")}</li>
            </ul>
            {failed ? <p role="alert" className={cn(ERROR_BOX_CLASS, "text-ds-subhead mt-ds-lg")}>{t("commerce.sheet.error")}</p> : null}
            <div className="gap-ds-md mt-ds-xl flex flex-wrap">
              <button
                type="button"
                onClick={() => void download()}
                disabled={busy}
                aria-busy={busy}
                className={cn("bg-ds-tint text-ds-on-tint h-ds-size-button rounded-ds-full px-ds-2xl text-ds-headline inline-flex items-center justify-center font-semibold transition hover:opacity-90 disabled:opacity-ds-disabled max-sm:w-full", FOCUS_RING_CLASS)}
              >
                {t("commerce.sheet.download")}
              </button>
              <a href={url} target="_blank" rel="noreferrer" className={cn(QUIET_PILL_CLASS, "h-ds-size-button max-sm:w-full")}>
                {t("commerce.sheet.open")}
              </a>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}

function save(pdf: Uint8Array, fileName: string) {
  const url = URL.createObjectURL(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // The browser has taken the file by then; a sooner revoke stops Safari's.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
