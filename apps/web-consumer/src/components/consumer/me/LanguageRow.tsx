"use client";

import { ChevronsUpDown, Languages } from "lucide-react";
import { useGuestLanguage } from "@/i18n/GuestLanguageProvider";
import { APP_LANGUAGES, isAppLanguage, LANGUAGE_NAMES } from "@/i18n/language";
import { useT } from "@/i18n/useT";
import { IconChip, RowDivider } from "./settings-rows";

// SETTINGS › LANGUAGE (MESITA-5734; Pato, Genesis L2 point 19: "a language
// setting in Settings in the Consumer App"). Device language, English,
// Español, Português (Brasil): each name in its own language, so a guest
// who cannot read the current one still finds theirs. The row draws like
// Phone (icon, label, the current value under it) and the phone's own
// picker opens on a tap: a native <select> laid over the whole row, so the
// choice needs no sheet and no page. Choosing saves through
// consumer-profile-update and switches the app at once.
//
// Shown only while the `guest_language` flag is on (useGuestLanguage's
// `enabled`); off, Settings is exactly what it was. It brings its own
// hairline above it, so the hidden row leaves none behind.

/** The select's value for Device language (no saved choice). */
const DEVICE = "device";

export function LanguageRow() {
  const t = useT();
  const { enabled, active, choice, choose } = useGuestLanguage();
  if (!enabled) return null;

  const deviceWords = t("settings.deviceLanguage");
  const current = choice
    ? LANGUAGE_NAMES[choice]
    : `${deviceWords} · ${LANGUAGE_NAMES[active]}`;

  return (
    <>
      <RowDivider />
      <div className="hover:bg-muted relative flex w-full items-center gap-3 px-4 py-3 transition">
        <IconChip tint="muted">
          <Languages className="h-[18px] w-[18px]" />
        </IconChip>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">
            {t("settings.language")}
          </span>
          <span className="text-muted-foreground type-label block truncate">
            {current}
          </span>
        </span>
        <ChevronsUpDown
          className="text-muted-foreground h-4 w-4 shrink-0"
          aria-hidden
        />
        <select
          aria-label={t("settings.language")}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          value={choice ?? DEVICE}
          onChange={(e) => {
            const next = e.target.value;
            choose(isAppLanguage(next) ? next : null);
          }}
        >
          <option value={DEVICE}>{deviceWords}</option>
          {APP_LANGUAGES.map((code) => (
            <option key={code} value={code} lang={code}>
              {LANGUAGE_NAMES[code]}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
