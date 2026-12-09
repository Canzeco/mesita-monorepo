# Design

**How Mesita looks — the brand, the theme, and the design maps of the apps.** The maps say when to use what; token VALUES live in each app's `globals.css`, generated from `assets/brand/brand.json`. A token or pattern change updates the map here in the same PR, or the pattern doesn't ship.

The apps on main are **web-admin** (Admin, [admin.mesita.ai](https://admin.mesita.ai)), **web-business** (Mesita Business, [business.mesita.ai](https://business.mesita.ai)), **mobile** (the guest app), **web-landing** ([mesita.ai](https://mesita.ai)) and **web-service** (the staff page, [service.mesita.ai](https://service.mesita.ai)). This domain carries a design map for web-admin (§C) and web-landing (§E). The phone's look is Docs › Apps and its `theme.ts`. Mesita Business has no design map of its own: it wears the console voice of §C, its look lives in its shell (`apps/web-business/src/components/shell/`) and its `globals.css` tokens, and its page list is §F1. Four action colours, one per thing a person does, are in §B2.

## Topics

- [A. The theme law](theme-law.md)
- [B. Brand system — the guide (`brand.json` wins on any disagreement)](brand-system.md)
  - [B1. The Beta tag](brand-beta-tag.md)
  - [B2. Colour — pink, actions, statuses, gradients](brand-colour.md)
  - [B3. Type and voice](brand-type-and-voice.md)
- [C. Design map — web-admin](design-map-web-admin.md)
- [E. Design map — web-landing (mesita.ai)](design-map-web-landing.md)
- [F. Design pass — every console page, its brief and its rules](design-pass.md)
  - [F1. The pages](design-pass-pages.md)
  - [F2. The brief every page session receives](design-pass-brief.md)
  - [F3. The rules of the pass](design-pass-rules.md)
  - [F4. The log — Admin, manage pages](design-pass-log.md)
  - [F4a. The log — Admin, configuration pages](design-pass-log-admin-config.md)
  - [F4b. The log — Mesita Business, place and account pages](design-pass-log-business.md)
  - [F4c. The log — Mesita Business, money and guest pages](design-pass-log-business-money.md)
  - [F5. The kits — what every page inherits](design-pass-kits.md)

**History.** §D, the web guest app's design map, was deleted with `apps/web-consumer` (MESITA-6289).
