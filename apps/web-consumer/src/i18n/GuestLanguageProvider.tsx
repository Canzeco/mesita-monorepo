"use client";

// THE GUEST'S LANGUAGE, FOR THE WHOLE SHELL (MESITA-5734). Mounted once by
// the (shell) layout, which passes the `guest_language` flag it read from
// consumer-profile-get. Off (or no signed-in guest to read it for), the app
// stays in English, Settings shows no Language row, and nothing here runs.
//
// On, the language is ./language.ts's pick: the saved consumers.locale, else
// the browser's, else English. It drives the three readers at once:
// i18next (every useT() string), the place screen's own catalog
// (PlaceProfileI18nProvider), and <html lang>. A choice in Settings writes
// the profile row in the screen cache first, so the app switches on the tap
// with no reload, then saves it through consumer-profile-update; a refused
// save puts the old choice back.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { PlaceProfileI18nProvider } from "@mesita/place-profile";
import { apiUpdateConsumerProfile } from "@/lib/api/profile";
import { PROFILE_KEY, readCached, writeCached } from "@/lib/screen-cache";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { useConsumerProfile } from "@/lib/use-consumer-profile";
import { toast } from "@/lib/toast";
import i18n from "./config";
import {
  activeLanguage,
  deviceLanguage,
  isAppLanguage,
  type AppLanguage,
} from "./language";
import type { ConsumerProfile } from "@/lib/api/profile";

export type GuestLanguage = {
  /** The flag: false hides Settings' Language row. */
  enabled: boolean;
  /** The language the app reads in now. */
  active: AppLanguage;
  /** The saved choice; null = Device language. */
  choice: AppLanguage | null;
  /** Saves a choice (null = Device language) and switches at once. */
  choose: (next: AppLanguage | null) => void;
};

const OFF: GuestLanguage = {
  enabled: false,
  active: "en",
  choice: null,
  choose: () => {},
};

const GuestLanguageContext = createContext<GuestLanguage>(OFF);

/** The guest's language and the Settings choice (MESITA-5734). */
export function useGuestLanguage(): GuestLanguage {
  return useContext(GuestLanguageContext);
}

function subscribeDeviceLanguage(onChange: () => void): () => void {
  window.addEventListener("languagechange", onChange);
  return () => window.removeEventListener("languagechange", onChange);
}

function readDeviceLanguage(): AppLanguage {
  return deviceLanguage(
    navigator.languages?.length ? navigator.languages : [navigator.language],
  );
}

export function GuestLanguageProvider({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactNode;
}) {
  // Off renders the tree exactly as before: no profile read, no switch.
  if (!enabled) return <>{children}</>;
  return <FollowGuestLanguage>{children}</FollowGuestLanguage>;
}

function FollowGuestLanguage({ children }: { children: ReactNode }) {
  const { data } = useConsumerProfile();
  const getSupabase = useLazyBrowserSupabase();
  const choice = isAppLanguage(data?.locale) ? data.locale : null;

  // The browser's language, null on the server and while hydrating, so the
  // server render and the first client render agree (both on the saved
  // choice, or English). A change in the browser's list follows.
  const device = useSyncExternalStore(
    subscribeDeviceLanguage,
    readDeviceLanguage,
    () => null,
  );

  const active = activeLanguage({ enabled: true, saved: choice, device });

  useEffect(() => {
    if (i18n.language !== active) void i18n.changeLanguage(active);
    document.documentElement.lang = active;
  }, [active]);

  // Two taps in a row: the saves go one after the other, so the server and
  // the cached row both end on the last tap, and only the last one's
  // failure may put a choice back.
  const latest = useRef(0);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const choose = useCallback(
    (next: AppLanguage | null) => {
      const before = readCached<ConsumerProfile>(PROFILE_KEY);
      if (!before) return;
      const turn = ++latest.current;
      writeCached<ConsumerProfile>(PROFILE_KEY, { ...before, locale: next });
      const save = saving.current.then(() =>
        apiUpdateConsumerProfile(getSupabase(), { locale: next }),
      );
      saving.current = save.catch(() => undefined);
      save.catch(() => {
        if (turn !== latest.current) return;
        const now = readCached<ConsumerProfile>(PROFILE_KEY);
        writeCached<ConsumerProfile>(PROFILE_KEY, {
          ...(now ?? before),
          locale: before.locale ?? null,
        });
        toast.error(i18n.t("settings.languageNotSaved"));
      });
    },
    [getSupabase],
  );

  const value = useMemo<GuestLanguage>(
    () => ({ enabled: true, active, choice, choose }),
    [active, choice, choose],
  );

  return (
    <GuestLanguageContext.Provider value={value}>
      <PlaceProfileI18nProvider locale={active}>
        {children}
      </PlaceProfileI18nProvider>
    </GuestLanguageContext.Provider>
  );
}
