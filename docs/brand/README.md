# Brand

**Mesita's brand is one JSON file that a script turns into every app's colours, fonts, logos and icons.** `assets/brand/brand.json` holds the pink, the action and status colours, the gradients, the type families, scale and weights, the logo geometry, the Beta tag and the app icon colours. `deno task sync-brand` (`scripts/sync-brand.ts`) reads it, checks it, and writes the outputs: the logo SVGs (and their PNG and PDF copies), the generated `BRAND-TOKENS` block inside each web app's `globals.css`, each web app's `src/components/brand/*`, the app icons, and the phone's `apps/mobile/shared/src/generated/brand.ts`. Nobody edits a generated file by hand; the `brand.yml` workflow runs `sync-brand --check` and fails on any drift. When `brand.json` and anything else disagree, `brand.json` wins.

The brand has seven targets: the six web apps (web-admin, web-business, web-landing, web-service, web-rewards, web-go) and the phone (`apps/mobile`). They share one pink, one set of colours that each mean one thing (an action colour per thing a person does, a status colour per ticket state), one body font (Inter) and one voice. On top of that shared layer each app keeps its own semantic tokens (`--background`, `--primary`, `--card` and so on) outside the generated block, which is how Admin wears pink, Mesita Business wine, and the guest apps grey and ink. Those looks are the [theme law](theme-law.md).

The readable version of the brand is the unlisted page [admin.mesita.ai/brand](https://admin.mesita.ai/brand) in web-admin, drawn from the generated tokens and components, so it cannot disagree with what ships. How each app lays its screens out is [Design](../design/README.md).

## Topics

- [The theme law](theme-law.md)
- [The brand system](system.md)
- [Colour](colour.md)
- [Type and voice](type-and-voice.md)
- [The Beta tag](beta-tag.md)
