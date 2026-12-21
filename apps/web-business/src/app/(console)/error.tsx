"use client";

import { startTransition } from "react";
import { useRouter } from "next/navigation";
import { CTA_BUTTON_CLASS } from "@/lib/ui-classes";
import { useT } from "@/i18n/useT";

// A console page whose read failed keeps the frame and the side menu; only
// the body becomes this. The refresh asks the server again.
export default function ConsoleError({ reset }: { reset: () => void }) {
  const router = useRouter();
  const t = useT();
  return (
    <div role="alert" className="flex flex-1 flex-col items-center justify-center px-4 py-8 text-center">
      <h2 className="text-ds-title-3 font-semibold tracking-tight">{t("errors.pageTitle")}</h2>
      <p className="text-muted-foreground mt-2 max-w-md text-ds-subhead">{t("errors.pageBody")}</p>
      <button
        type="button"
        className={`${CTA_BUTTON_CLASS} mt-5`}
        onClick={() =>
          startTransition(() => {
            router.refresh();
            reset();
          })
        }
      >
        {t("common.label.tryAgain")}
      </button>
    </div>
  );
}
