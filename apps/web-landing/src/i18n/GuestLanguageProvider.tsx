"use client";

// THE VISITOR'S LANGUAGE, FOR THE WHOLE GUEST WEB (MESITA-6435), imported from
// the old guest web's provider (MESITA-5734) and stripped: the web has no
// account, so there is no profile read and no write. The rule is
// `readingLanguage` (language.ts): an /es/ address, the visitor's choice (a
// cookie), the device (the request's Accept-Language on the server, then the
// browser's own list), English.
//
// AN /es/ ADDRESS (MESITA-8167) reads in Spanish, and so does what the visitor
// opens from it (a place, Add), kept in memory until they pick a language or
// load a page afresh. A language picked on a city's page takes that page's
// address in the language, in place, so the map and the list stay; a pick also
// beats an address in the other language reached with Back.
//
// It drives the three readers at once: every useT() string (useT asks
// i18next for this language by name, so the server render and the first
// paint are already in it), the place screen's own catalog
// (PlaceProfileI18nProvider), and <html lang>. Leaving the guest web puts
// both back to English, as the rest of the site is.

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { PlaceProfileI18nProvider } from "@mesita/place-profile";
import i18n from "./config";
import { cityHref, guideAddress, isSpanishAddress } from "@/lib/guide-address";
import {
  deviceLanguage,
  isAppLanguage,
  LANGUAGE_COOKIE,
  readingLanguage,
  type AppLanguage,
} from "./language";
import { showTexts, type GuestTexts } from "./texts";

type GuestLanguage = {
  /** The language the guest web reads in now. */
  active: AppLanguage;
};

const ENGLISH: GuestLanguage = { active: "en" };

const GuestLanguageContext = createContext<GuestLanguage>(ENGLISH);

/** The visitor's language; English outside the provider. */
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

// THE VISITOR'S OWN CHOICE (MESITA-7442): the top bar's EN / ES, kept in a
// cookie so the server render says it too. It wins over the device.
const choiceListeners = new Set<() => void>();

function subscribeChoice(onChange: () => void): () => void {
  choiceListeners.add(onChange);
  return () => choiceListeners.delete(onChange);
}

function readChoice(): AppLanguage | null {
  const found = document.cookie.split("; ").find((c) => c.startsWith(`${LANGUAGE_COOKIE}=`));
  const value = found ? decodeURIComponent(found.slice(LANGUAGE_COOKIE.length + 1)) : null;
  return isAppLanguage(value) ? value : null;
}

/** The language picked since this page loaded, which beats an /es/ address. */
let pickedNow: AppLanguage | null = null;
const readPicked = () => pickedNow;
const nothingPicked = () => null;

/** Read the guest web in this language from now on. */
export function chooseLanguage(language: AppLanguage): void {
  document.cookie = `${LANGUAGE_COOKIE}=${encodeURIComponent(language)}; path=/; max-age=31536000; samesite=lax`;
  pickedNow = language;
  for (const tell of choiceListeners) tell();
}

// useLayoutEffect warns on the server; the server has no <html> to set.
const useClientLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export function GuestLanguageProvider({
  device = null,
  chosen = null,
  texts,
  children,
}: {
  /** The request's Accept-Language, read on the server (language.ts). */
  device?: AppLanguage | null;
  /** The visitor's own choice, read from its cookie on the server. */
  chosen?: AppLanguage | null;
  /** What an admin changed, read on the server (server-texts.ts). */
  texts: GuestTexts;
  children: ReactNode;
}) {
  const deviceNow = useDeviceLanguage(device);
  const choice = useSyncExternalStore(subscribeChoice, readChoice, () => chosen);
  const picked = useSyncExternalStore(subscribeChoice, readPicked, nothingPicked);
  const pathname = usePathname() ?? "/";
  // Once on an /es/ address, Spanish stays on the pages opened from it.
  const onSpanish = isSpanishAddress(pathname);
  const [cameSpanish, setCameSpanish] = useState(onSpanish);
  if (onSpanish && !cameSpanish) setCameSpanish(true);
  const active =
    picked ??
    readingLanguage({
      spanishAddress: onSpanish || cameSpanish,
      chosen: choice,
      device: deviceNow,
    });

  // A city's page takes its address in the picked language.
  useEffect(() => {
    const at = picked ? guideAddress(pathname) : null;
    if (!at?.cityId || at.spanish === (picked === "es-MX")) return;
    window.history.replaceState(
      null,
      "",
      cityHref(at.cityId, !at.spanish) + window.location.search,
    );
  }, [picked, pathname]);

  // Before any child reads a word, on the server and in the browser alike, so
  // the first paint already says them (MESITA-7422).
  showTexts(texts);

  // Before the browser paints: <html lang> and the shared instance.
  useClientLayoutEffect(() => {
    if (i18n.language !== active) void i18n.changeLanguage(active);
    document.documentElement.lang = active;
  }, [active]);

  // Leaving the guest web: English again, as the rest of the site is.
  useClientLayoutEffect(
    () => () => {
      if (i18n.language !== "en") void i18n.changeLanguage("en");
      document.documentElement.lang = "en";
    },
    [],
  );

  const value = useMemo<GuestLanguage>(() => ({ active }), [active]);

  return (
    <GuestLanguageContext.Provider value={value}>
      <PlaceProfileI18nProvider locale={active}>
        {children}
      </PlaceProfileI18nProvider>
    </GuestLanguageContext.Provider>
  );
}
