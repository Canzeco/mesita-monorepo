"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Link2 } from "lucide-react";

import { CloseButton } from "../modal/parts";
import { usePlaceCopy } from "./copy";
import { PlaceDialog } from "./Dialog";
import { copyToClipboard } from "./share";

// SHARE, where the browser has no share sheet (MESITA-6948, the Design
// canvas's Share board): the place's name, one line, and its address in a
// field with Copy. Copied, the field says so for two seconds. Where there is
// a share sheet (phones, Safari) the OS sheet opens instead (share.ts).
export function ShareModal({
  url,
  placeName,
  onClose,
}: {
  /** The address to share; null when closed. */
  url: string | null;
  placeName: string | null;
  onClose: () => void;
}) {
  const t = usePlaceCopy();
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => {
    if (copied === null) return;
    const id = setTimeout(() => setCopied(null), 2_000);
    return () => clearTimeout(id);
  }, [copied]);
  const shown = url ? url.replace(/^https?:\/\//, "") : "";
  const close = () => {
    setCopied(null);
    onClose();
  };
  return (
    <PlaceDialog open={url !== null} onClose={close} ariaLabel={t("shareTitle", { place: placeName ?? "" })}>
      <CloseButton onClick={close} />
      <div className="flex flex-col gap-4 p-6" data-place-share>
        <div className="flex flex-col gap-1.5 pr-10">
          <p className="text-[22px] leading-[26px] font-extrabold tracking-[-0.02em]">
            {t("shareTitle", { place: placeName ?? "" })}
          </p>
          <p className="text-[15px] leading-[22px] text-[#5c5c5c]">{t("shareLine")}</p>
        </div>
        <div className="flex h-[50px] items-center gap-2.5 rounded-xl border border-[#dcdcd8] pr-1.5 pl-3.5">
          <Link2 aria-hidden className="size-[17px] shrink-0 text-[#5c5c5c]" strokeWidth={2} />
          <span className="min-w-0 flex-1 truncate text-[14.5px]">{shown}</span>
          <button
            type="button"
            onClick={() => {
              if (url) void copyToClipboard(url).then(setCopied);
            }}
            className="flex h-[38px] shrink-0 items-center gap-1.5 rounded-[9px] bg-[#171717] px-3.5 text-sm font-bold text-white transition outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[#171717] focus-visible:ring-offset-2"
          >
            <Copy aria-hidden className="size-[15px]" strokeWidth={2.2} />
            {t("copyLink")}
          </button>
        </div>
        {copied !== null ? (
          <p
            role="status"
            className={`flex items-center gap-2 text-[13.5px] font-semibold ${copied ? "text-[#0f8a4b]" : "text-[#b3131f]"}`}
          >
            {copied ? <Check aria-hidden className="size-4" strokeWidth={2.8} /> : null}
            {copied ? t("linkCopied") : t("shareFailed")}
          </p>
        ) : null}
      </div>
    </PlaceDialog>
  );
}
