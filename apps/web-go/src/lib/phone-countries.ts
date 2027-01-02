// The countries a sign-in code is texted to: the server's list
// (_shared/consumers/sign-in-code.ts), Mexico first.
const DIALS: Readonly<Record<string, string>> = {
  MX: "52", US: "1", CA: "1", AR: "54", BR: "55", CL: "56", CO: "57", PE: "51", ES: "34", FR: "33", DE: "49", IT: "39", PT: "351", GB: "44",
};

export type GoCountry = { code: string; name: string; dial: string };

export function phoneCountries(language: string): GoCountry[] {
  const names = new Intl.DisplayNames([language], { type: "region" });
  return Object.entries(DIALS).map(([code, dial]) => ({ code, dial, name: names.of(code) ?? code }));
}

export const phoneCountry = (code: unknown, language: string) => phoneCountries(language).find((c) => c.code === code) ?? null;
