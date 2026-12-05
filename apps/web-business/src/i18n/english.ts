// The English catalog's `t`, for a plain lib function that builds a sentence
// (MESITA-5832). Such a function takes the caller's `t` (useT() in a
// component, getServerT() on the server) and defaults to this one, so a test
// or a caller with no language reads the English sentence from the same
// catalog the screen reads: one source of the words, never a second literal.

import type { TFunction } from "i18next";
import { createConsoleI18n } from "./config";

export const EN_T: TFunction = createConsoleI18n("en").t;
