import { createContext, useContext, type ReactNode } from "react";

/** The few sentences shared components say on their own (MESITA-5833).
 *  components/ reads no catalog (it imports only components and theme), so
 *  the root layout passes them in, read from the catalogs in the guest's
 *  language; English until it does. */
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

export function WordsProvider({ words, children }: { words: ComponentWords; children: ReactNode }) {
  return <Words.Provider value={words}>{children}</Words.Provider>;
}

export function useWords(): ComponentWords {
  return useContext(Words);
}
