// THE GUEST'S LANGUAGE ON THE PHONE (MESITA-5827, the web's MESITA-5734).
//
// useFollowLanguage runs once, in the root layout: while the
// `guest_language` flag is on (consumer-profile-get answers it beside the
// row), it switches i18next to ../../lib/i18n/language.ts's pick: the saved
// consumers.locale, else the phone's first language with a catalog, else
// English. Off, or signed out, or before the profile is read, the app reads
// English, exactly as before.
//
// useGuestLanguage is what Settings' Language row reads and calls. A choice
// writes the cached profile first, so the app switches on the tap, then
// saves `locale` through consumer-profile-update (Device language saves
// null). Saves run one after the other, so the server ends on the last tap;
// a refused save puts back the locale the server last kept, and only the last tap's
// failure may do so.

import { useLocales } from "expo-localization";
import { useCallback, useEffect, useMemo } from "react";
import { Alert } from "react-native";

import { patchMyProfile, setMyProfile, useMyProfile } from "@/features/auth";
import i18n from "@/lib/i18n/config";
import {
  activeLanguage,
  deviceLanguage,
  type AppLanguage,
} from "@/lib/i18n/language";

import { saveLanguage } from "./hub";

export type GuestLanguage = {
  /** The flag: false hides Settings' Language row. */
  enabled: boolean;
  /** The language the app reads in now. */
  active: AppLanguage;
  /** The phone's own pick, shown beside Device language. */
  device: AppLanguage;
  /** The saved choice; null = Device language. */
  choice: AppLanguage | null;
  /** Saves a choice (null = Device language) and switches at once. */
  choose: (next: AppLanguage | null) => void;
};

/** The phone's languages, in its settings' order; a change follows. */
function usePhoneLanguage(): AppLanguage {
  const locales = useLocales();
  return deviceLanguage(locales.map((l) => l.languageTag));
}

// Module state, not a ref: the root layout and the Settings row are two
// readers of one queue. `confirmed` is the locale the server last kept: a
// refused last save puts it back, not the previous tap's unsaved choice.
let latest = 0;
let pending = 0;
let confirmed: AppLanguage | null = null;
let saving: Promise<unknown> = Promise.resolve();

export function useGuestLanguage(): GuestLanguage {
  const profile = useMyProfile().data;
  const device = usePhoneLanguage();
  const enabled = profile?.guestLanguage === true;
  const choice = profile?.locale ?? null;
  const active = activeLanguage({ enabled, saved: choice, device });

  const choose = useCallback(
    (next: AppLanguage | null) => {
      if (!profile) return;
      const guestId = profile.id;
      if (pending === 0) confirmed = profile.locale ?? null;
      pending += 1;
      const turn = ++latest;
      patchMyProfile(guestId, { locale: next });
      const save = saving.then(() => saveLanguage(next));
      saving = save.catch(() => undefined);
      save
        .then(
          (saved) => {
            confirmed = saved.locale ?? null;
            if (turn === latest) setMyProfile(saved);
          },
          () => {
            if (turn !== latest) return;
            patchMyProfile(guestId, { locale: confirmed });
            Alert.alert(i18n.t("settings.languageNotSaved"));
          },
        )
        .finally(() => {
          pending -= 1;
        });
    },
    [profile],
  );

  return useMemo(
    () => ({ enabled, active, device, choice, choose }),
    [enabled, active, device, choice, choose],
  );
}

/** Mounted once by the root layout: i18next follows the guest's language. */
export function useFollowLanguage(): void {
  const { active } = useGuestLanguage();
  useEffect(() => {
    if (i18n.language !== active) void i18n.changeLanguage(active);
  }, [active]);
}
