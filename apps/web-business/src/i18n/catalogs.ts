// THE CATALOGS, one folder per page or namespace (MESITA-5898). Each folder
// under ./locales holds that namespace's en.json and es-MX.json and
// an index.ts that pairs them; this file only lists the folders, one
// line each in alphabetical order, and builds each language's catalog from
// them. A key is still "<namespace>.<key>" (t("account.about")).
//
// Why folders: two PRs that add sentences to two pages edit two folders and
// never the same file. A new page adds its folder and one line in each list
// below, in its alphabetical place, which git merges beside another new line.

import type { ConsoleLanguage } from "./languages";

import account from "./locales/account";
import add from "./locales/add";
import appbar from "./locales/appbar";
import advances from "./locales/advances";
import bids from "./locales/bids";
import claim from "./locales/claim";
import commerce from "./locales/commerce";
import common from "./locales/common";
import credit from "./locales/credit";
import customers from "./locales/customers";
import errors from "./locales/errors";
import general from "./locales/general";
import guarantor from "./locales/guarantor";
import language from "./locales/language";
import ledger from "./locales/ledger";
import monitor from "./locales/monitor";
import offers from "./locales/offers";
import onboard from "./locales/onboard";
import onboarding from "./locales/onboarding";
import owner from "./locales/owner";
import payouts from "./locales/payouts";
import places from "./locales/places";
import premier from "./locales/premier";
import profile from "./locales/profile";
import rewards from "./locales/rewards";
import search from "./locales/search";
import signin from "./locales/signin";
import tabs from "./locales/tabs";
import views from "./locales/views";

const NAMESPACES = {
  account,
  add,
  appbar,
  advances,
  bids,
  claim,
  commerce,
  common,
  credit,
  customers,
  errors,
  general,
  guarantor,
  language,
  ledger,
  monitor,
  offers,
  onboard,
  onboarding,
  owner,
  payouts,
  places,
  premier,
  profile,
  rewards,
  search,
  signin,
  tabs,
  views,
} as const;

/** One language's catalog: every namespace's sentences under its name. */
type ConsoleCatalog = Record<string, unknown>;

function catalogFor(lang: ConsoleLanguage): ConsoleCatalog {
  return Object.fromEntries(Object.entries(NAMESPACES).map(([name, languages]) => [name, languages[lang]]));
}

/** The two catalogs, built once per module load. */
export const CONSOLE_CATALOGS: Readonly<Record<ConsoleLanguage, ConsoleCatalog>> = {
  en: catalogFor("en"),
  "es-MX": catalogFor("es-MX"),
};
