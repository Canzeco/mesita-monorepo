# Token parity: the phone's place screen against the web's

`scripts/token-parity.ts` reads the phone's place screen and the web's (`packages/place-profile`) and prints every difference in colours, radii, shadows, type and words, so drift between the two is caught by CI, not by eye. What each part of the screen should match is [The place screen](place-screen.md).

**Run it:** `deno task token-parity`. With `--strict` it runs in `deno task verify checks` and in a required job of `.github/workflows/rules.yml`, whose path filter covers `apps/*/src/**`, `apps/*/*/src/**` (the phone apps), `packages/*/src/**` and `scripts/**`.

## What it compares

Every file is read as text, never imported (`theme.ts` imports React Native), with comments stripped first.

- **Colours:** every hex or palette colour a place-profile class writes (`bg-[#00D66F]`, `text-emerald-600`, `/15` opacity included) against every colour of the design system the phone reads (`apps/mobile/shared/src/generated/design-system.ts`). The package draws with the system's `ds-` utilities (`bg-ds-tint`, MESITA-7506), which are equal by construction and not compared; a hex or palette class is what this still catches. A palette step resolves through the script's `PALETTE` (Tailwind v4, as hex); a step the web starts using and `PALETTE` lacks is printed as unresolved.
- **Radii:** each `rounded-<step>` the web uses, resolved through the host's `--radius` (`apps/web-business/src/app/globals.css`; the other web hosts set the same value), against `radius.<step>`. Plain `rounded` is Tailwind's fixed 4px against `radius.base`.
- **Shadows:** each `shadow-<step>` other than `shadow-ds-*`, the host's `--shadow-<step>` or Tailwind's default, against the system's shadows. A class ends at a space or a quote, so a prop named `rounded` or a `shadow:` key is not a class.
- **Type:** each `text-<step>` against the phone's `text.<step>` (size and line height); an arbitrary size (`text-[13px]`) against every font size the phone's theme defines.
- **Words:** each key of the place catalog (`packages/place-profile/src/i18n/catalog.ts`, copied to `apps/mobile/shared/src/generated/shared/i18n/catalog.ts`) that one side names and the other never does; the catalog's languages against the phone's locales; a phone `place.*` key missing in one locale; a phone `place.*` English sentence that is word for word a catalog sentence.

Only web → phone is listed for tokens: the phone's theme serves every guest screen, so a phone token the place screen never uses is not drift.

## Strict mode

`--strict` exits 1 on any difference `ALLOWED` does not excuse, and on an `ALLOWED` entry that excuses nothing. Without the flag it prints and exits 0. A new difference is fixed on the phone, or goes into `ALLOWED` in the script, keyed by the id it prints, with the reason as the value.

## What stays apart, and why

- The web's Buy Credits confirm, receipt and error steps read catalog keys the phone's own buying screens never use.
- The phone's Add flow reports a failed create on its own done screen.

Everything else matches. The six place screen colours MESITA-7506 held back (the blue active tab, the #3a3a3a tiles, the sky website mark, the red address pin, the pale green How it works scene, the half-green sold-out voucher) moved onto the system in MESITA-7618: the lit tab and the website mark `tint-text`, the tiles `ink`, the address pin `tint`, the distance arrow `muted`, the scene and the sold-out voucher `buy-credits-wash`, as the phone draws them. The phone's radius scale is the web hosts' on every guest screen, the empty Overview and Activity states are the web's, and the place screen's fact colours and How it works art match the web.
