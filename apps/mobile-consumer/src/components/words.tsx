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

export const ENGLISH_WORDS: ComponentWords = {
  somethingWrong: "Something went wrong",
  noConnection: "No connection",
  verifiedOnMesita: "Verified on Mesita",
  notVerifiedOnMesita: "Not verified on Mesita",
  verifiedLine: "This Instagram account is verified on Mesita: its owner proved it by message.",
  notVerifiedLine: "This Instagram account hasn't been verified.",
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
