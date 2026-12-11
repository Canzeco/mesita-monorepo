# 15. Token parity: the phone's place screen against the web's

`scripts/token-parity.ts` reads the phone's place screen and the web's (`packages/place-profile`) and prints every difference, so drift is not found by hand.

**Run it:** `deno task token-parity`. `--strict` runs in `deno task verify checks` (the "instruction files in sync" lane of `scripts/verify.ts`) and in that required job of `rules.yml`, whose path filter covers `apps/*/src/**`, `packages/*/src/**` and `scripts/**`.

**What it compares.** Every file is read as text, never imported (`theme.ts` imports React Native); comments are stripped first.

- **Colours:** every Tailwind colour a place-profile class writes (`bg-[#00D66F]`, `text-emerald-600`, `/15` opacity included) against the values of `colors` in `apps/mobile/src/theme.ts`, `WEB_COLORS` and `BRAND` resolved. A palette step resolves through the script's `PALETTE` (Tailwind v4, as hex); a step the web starts using and `PALETTE` lacks is printed as unresolved.
- **Radii:** each `rounded-<step>` the web uses, resolved through the host's `--radius` (`apps/web-business/src/app/globals.css`; web-admin and web-landing set the same value), against `radius.<step>`. Plain `rounded` is Tailwind's fixed 4px against `radius.base`.
- **Shadows:** each `shadow-<step>`, the host's `--shadow-<step>` or Tailwind v4's default, against the values of `shadow` in `theme.ts`.
- **Type:** each `text-<step>` against the phone's `text.<step>` (size and line height, from the generated `BRAND_TYPE.scale`); an arbitrary size (`text-[13px]`) against every font size the phone's theme types.
- **Words:** each key of the place catalog (`packages/place-profile/src/i18n/catalog.ts`, copied to `apps/mobile/src/generated/shared/i18n/catalog.ts`) that one side names as a string literal and the other never does; the catalog's languages against the phone's `locales/*.json`; a phone `place.*` key missing in one of its locales; a phone `place.*` English sentence that is word for word a catalog sentence (`{{x}}` read as `{x}`).

Only web → phone is listed for tokens: the phone's theme serves every guest screen, so a phone token the place screen never uses is no drift.

**Strict.** `--strict` exits 1 on any difference `ALLOWED` does not excuse and on an `ALLOWED` entry that excuses nothing; CI runs it so. Without the flag it prints and exits 0. A new difference is fixed on the phone, or goes into `ALLOWED` in the script, keyed by the id it prints, with the reason as the value.

**What stays apart, and why.** `#00c265` is a hover; a phone has none. The web's Buy Credits confirm, receipt and error steps read catalog keys the phone's own buying screens never do. The phone's Add flow says a failed create on its own done screen. Everything else matches: the phone's radius scale is the web hosts' on every guest screen, the empty Overview and Activity states are the web's, and the place screen's facts (`placeGreen`, `placeRed`, `placeStar`) and Prepay's How it works art (`shadow.sm`) match the web.
