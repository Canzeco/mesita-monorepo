"use client";

import { QRCodeSVG } from "qrcode.react";
import { DS_COLOR } from "@/generated/design-system";
import { useT } from "@/i18n/useT";
import { cn } from "@/lib/utils";

/** The address every QR and store button points at (MESITA-6431): one page
 *  we own. Today it says the app is coming; at launch (J11, MESITA-6443) it
 *  sends to the right store. The QR never changes. */
const APP_URL = "https://mesita.ai/consumer-app";

/** The QR to mesita.ai/app: ink on a white tile with a hairline, as the
 *  phone app draws a code. */
export function AppQr({
  size = 168,
  className,
}: {
  size?: number;
  className?: string;
}) {
  const t = useT();
  return (
    <div
      className={cn(
        "border-border bg-ds-paper inline-flex rounded-(--ds-radius-md) border p-3",
        className,
      )}
      data-app-qr
    >
      <QRCodeSVG
        value={APP_URL}
        size={size}
        level="M"
        bgColor={DS_COLOR.paper}
        fgColor={DS_COLOR.ink}
        role="img"
        aria-label={t("guest.getApp.qr")}
      />
    </div>
  );
}
