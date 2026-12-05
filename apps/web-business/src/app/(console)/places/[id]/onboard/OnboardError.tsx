"use client";

// Onboard's error state (MESITA-5770): business-payments-get did not answer,
// so no step is drawn (a step drawn from no read could look done or open by
// guess). The server's own words, then Reload. The sentence reads in the
// owner's language; the button stays English, the console's rule.

import { WarningCircleIcon } from "@phosphor-icons/react/dist/ssr";
import { Card } from "@/components/shell/Page";
import { ACTION } from "../payments/rows";
import { useT } from "@/i18n/useT";

export function OnboardError({ message, href }: { message: string; href: string }) {
  const t = useT();
  return (
    <Card className="border-destructive/40 flex flex-col gap-4 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-start gap-3 text-sm" role="alert">
        <WarningCircleIcon size={20} weight="bold" className="text-destructive mt-px shrink-0" aria-hidden />
        <div className="min-w-0">
          <p className="text-base font-semibold">{t("onboard.loadFailed")}</p>
          <p className="text-muted-foreground mt-1 text-pretty">{t("onboard.loadFailedHint")}</p>
          <p className="text-muted-foreground mt-1 text-xs break-words">{message}</p>
        </div>
      </div>
      {/* A plain link, so Reload is a full fresh read of the page. */}
      <a href={href} className={ACTION}>
        Reload
      </a>
    </Card>
  );
}
