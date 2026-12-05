"use client";

// THE GUEST'S LANGUAGE, FOR THE WHOLE SHELL (MESITA-5734). Mounted once by
// the (shell) layout, which passes the `guest_language` flag it read from
// consumer-profile-get and the browser's language from the request's
// Accept-Language. Off (or no signed-in guest to read it for), the app stays
// in English, Settings shows no Language row, and nothing here runs.
//
// On, the language is ./language.ts's pick: the saved consumers.locale, else
// the browser's, else English. It drives the three readers at once: every
// useT() string (useT asks i18next for this language by name, so the server
// render and the first paint are already in it, MESITA-5899), the place
// screen's own catalog (PlaceProfileI18nProvider), and <html lang>. The
// shared i18next instance follows too, for the few lines read outside React
// (a toast). Unmounted (sign-out, the flag turned off) both go back to
// English. A choice in Settings writes the profile row in the screen cache
// first, so the app switches on the tap with no reload, then saves it
// through consumer-profile-update one save at a time (./language-saver.ts);
// a refused save puts back what the server holds.

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { PlaceProfileI18nProvider } from "@mesita/place-profile";
import { apiUpdateConsumerProfile } from "@/lib/api/profile";
import { PROFILE_KEY, readCached, writeCached } from "@/lib/screen-cache";
import { createLanguageSaver } from "./language-saver";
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

/** The browser's language. `server` is what the request's Accept-Language
 *  said (the server render and hydration use it, so they agree); after
 *  hydration the browser's own list, and its changes, are read. */
function useDeviceLanguage(server: AppLanguage | null): AppLanguage | null {
  return useSyncExternalStore(
    subscribeDeviceLanguage,
    readDeviceLanguage,
    () => server,
  );
}

/** The language a sign-in sentence reads in (MESITA-5899): the guest's,
 *  inside the shell while the flag is on; elsewhere (Sign, before any
 *  account) the browser's, the one thing a signed-out guest has. */
export function useSignInLanguage(): AppLanguage {
  const guest = useGuestLanguage();
  const device = useDeviceLanguage(null);
  return guest.enabled ? guest.active : (device ?? "en");
}

// useLayoutEffect warns on the server; the server has no <html> to set.
const useClientLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export function GuestLanguageProvider({
  enabled,
  device = null,
  children,
}: {
  enabled: boolean;
  /** The request's Accept-Language, read on the server (language.ts). */
  device?: AppLanguage | null;
  children: ReactNode;
}) {
  // Off renders the tree exactly as before: no profile read, no switch.
  if (!enabled) return <>{children}</>;
  return (
    <FollowGuestLanguage serverDevice={device}>{children}</FollowGuestLanguage>
  );
}

function FollowGuestLanguage({
  serverDevice,
  children,
}: {
  serverDevice: AppLanguage | null;
  children: ReactNode;
}) {
  const { data } = useConsumerProfile();
  const getSupabase = useLazyBrowserSupabase();
  const choice = isAppLanguage(data?.locale) ? data.locale : null;
  const device = useDeviceLanguage(serverDevice);

  const active = activeLanguage({ enabled: true, saved: choice, device });

  // Before the browser paints: <html lang> and the shared instance.
  useClientLayoutEffect(() => {
    if (i18n.language !== active) void i18n.changeLanguage(active);
    document.documentElement.lang = active;
  }, [active]);

  // Leaving the shell (sign-out) or the flag going off: English again, as
  // the rest of the site is.
  useClientLayoutEffect(
    () => () => {
      if (i18n.language !== "en") void i18n.changeLanguage("en");
      document.documentElement.lang = "en";
    },
    [],
  );

  const [saver] = useState(() =>
    createLanguageSaver({
      read: () => {
        const row = readCached<ConsumerProfile>(PROFILE_KEY);
        return row ? (row.locale ?? null) : undefined;
      },
      write: (locale) => {
        const row = readCached<ConsumerProfile>(PROFILE_KEY);
        if (row) writeCached<ConsumerProfile>(PROFILE_KEY, { ...row, locale: isAppLanguage(locale) ? locale : null });
      },
      save: (locale) =>
        apiUpdateConsumerProfile(getSupabase(), {
          locale: isAppLanguage(locale) ? locale : null,
        }).then((row) => row.locale ?? null),
      onRefused: () => toast.error(i18n.t("settings.languageNotSaved")),
    }),
  );
  const choose = useCallback(
    (next: AppLanguage | null) => saver.choose(next),
    [saver],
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
