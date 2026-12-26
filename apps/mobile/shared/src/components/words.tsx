import { createContext, useContext, useMemo, type ReactNode } from "react";

import { useT } from "@/lib/i18n/useT";

/** The few sentences shared components say on their own (MESITA-5833).
 *  WordsProvider reads them from the catalogs in the guest's language. A
 *  component drawn outside the provider, such as the root error page when the
 *  root layout itself throws, says them in English. */
export type ComponentWords = {
  somethingWrong: string;
  noConnection: string;
  verifiedOnMesita: string;
  notVerifiedOnMesita: string;
  verifiedLine: string;
  notVerifiedLine: string;
  removeSavedTitle: string;
  removeSavedNamed: (name: string) => string;
  removeSavedPlace: string;
};

const ENGLISH_WORDS: ComponentWords = {
  somethingWrong: "Something went wrong",
  noConnection: "No connection",
  verifiedOnMesita: "Owner confirmed",
  notVerifiedOnMesita: "Owner not confirmed",
  verifiedLine: "Mesita has confirmed that this Instagram account belongs to this Mesita profile.",
  notVerifiedLine: "Mesita hasn't confirmed that this Instagram account belongs to this Mesita profile.",
  removeSavedTitle: "Remove from Liked?",
  removeSavedNamed: (name) => `${name} will leave your Liked places.`,
  removeSavedPlace: "This place will leave your Liked places.",
};

const Words = createContext<ComponentWords>(ENGLISH_WORDS);

export function WordsProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const words = useMemo<ComponentWords>(
    () => ({
      somethingWrong: t("search.return.wrong"),
      noConnection: t("app.error.noConnection"),
      verifiedOnMesita: t("me.instagram.markVerified"),
      notVerifiedOnMesita: t("me.instagram.markNotVerified"),
      verifiedLine: t("me.instagram.markVerifiedLine"),
      notVerifiedLine: t("me.instagram.markNotVerifiedLine"),
      removeSavedTitle: t("me.saved.removeTitle"),
      removeSavedNamed: (name) => t("me.saved.removeNamed", { name }),
      removeSavedPlace: t("me.saved.removePlace"),
    }),
    [t],
  );
  return <Words.Provider value={words}>{children}</Words.Provider>;
}

export function useWords(): ComponentWords {
  return useContext(Words);
}
