"use client";

import { ArrowsLeftRightIcon } from "@phosphor-icons/react/dist/ssr";
import { PlainCard, ROW_ACTION_CLASS } from "@/components/place-manage/SettingsRows";
import { BUSINESS_APP_STORE_URL, BUSINESS_PLAY_STORE_URL } from "@/lib/business-app-stores";
import { CONSUMER_URL } from "@/lib/routes";
import { ACCOUNT_LINE } from "./AccountCard";
import { pillClass } from "@/lib/ui-classes";
import { useLanguage, useT } from "@/i18n/useT";
import { CONSOLE_LANGUAGES, LANGUAGE_NAMES } from "@/i18n/languages";
import { cn } from "@/lib/utils";

// The console's language (MESITA-5825), under Settings on
// Account and nowhere else (MESITA-7535). Two buttons,
// English and Español, the one in use dark (Pato, 2026-12-19, MESITA-7471,
// design A; it was a select with "Browser language" first). Until a pick the
// console follows the browser; a pick switches it at once and is kept in a
// cookie on this browser. Hidden while `business_language` is off.
function LanguageSwitch() {
  const t = useT();
  const { language, choose } = useLanguage();
  return (
    <div role="group" aria-label={t("language.title")} className="bg-ds-fill flex w-fit shrink-0 gap-0.5 rounded-ds-sm p-0.5">
      {CONSOLE_LANGUAGES.map((l) => (
        <button key={l} type="button" aria-pressed={l === language} onClick={() => choose(l)} className={cn(pillClass(l === language), "h-8")}>
          {LANGUAGE_NAMES[l]}
        </button>
      ))}
    </div>
  );
}

/** Account › Settings (MESITA-7535; MESITA-7562): Language, while its flag
 *  is on, Notifications (MESITA-7660: one line saying they are set on the
 *  phone), then the guest app, the switch to the guest web in the same tab. */
export function AccountSettings() {
  const t = useT();
  const { enabled } = useLanguage();
  return (
    <PlainCard outside title={t("profile.label.settings")}>
      <div className="divide-hairline divide-y">
        {enabled ? (
          <div className={cn(ACCOUNT_LINE, "flex-wrap")}>
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="text-ds-headline font-semibold">{t("language.title")}</p>
              <p className="text-ds-muted">{t("language.about")}</p>
            </div>
            <LanguageSwitch />
          </div>
        ) : null}
        {/* Yours, like language (MESITA-7660): the switches are on the phone
            app's Account, the only place a push arrives (MESITA-7231). No
            line while that app is in no store (paused, MESITA-8132). */}
        {BUSINESS_APP_STORE_URL || BUSINESS_PLAY_STORE_URL ? (
          <div className={cn(ACCOUNT_LINE, "flex-wrap")}>
            <div className="min-w-0 flex-[1_1_14rem]">
              <p className="text-ds-headline font-semibold">{t("account.notifications")}</p>
              <p className="text-ds-muted">{t("account.notificationsWeb")}</p>
            </div>
          </div>
        ) : null}
        <div className={cn(ACCOUNT_LINE, "flex-wrap")}>
          <div className="min-w-0 flex-[1_1_14rem]">
            <p className="text-ds-headline font-semibold">{t("tabs.label.guestApp")}</p>
            <p className="text-ds-muted">{t("account.guestAbout")}</p>
          </div>
          {/* The same tab: it is a switch. */}
          <a href={CONSUMER_URL} className={ROW_ACTION_CLASS}>
            <ArrowsLeftRightIcon size={16} aria-hidden />
            {t("tabs.label.openMesita")}
          </a>
        </div>
      </div>
    </PlainCard>
  );
}
